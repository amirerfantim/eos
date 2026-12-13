"""Business logic for habits.

The list endpoint enriches each habit with streak stats. To avoid an N+1 query,
`all_done_dates` loads every completion in a single query and groups them in
memory, keyed by habit id.
"""

import datetime as dt
from collections import defaultdict

from sqlalchemy import and_, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.features.habits import stats
from app.features.habits.schemas import HabitCreate, HabitReorder, HabitUpdate
from app.models import Completion, Habit, HabitPause


def _days_mask(days: list[int], period: str) -> int:
    """Wire weekday list → stored mask; weekly goals are always every day."""
    return stats.ALL_DAYS if period == "week" else stats.list_to_days(days)


async def list_habits(session: AsyncSession) -> list[Habit]:
    """Return all habits in display order."""
    result = await session.execute(
        select(Habit).order_by(Habit.order, Habit.created_at)
    )
    return list(result.scalars().all())


def active_on(habit: Habit, day: dt.date) -> bool:
    """Whether a habit belongs to `day`: not archived, or archived after it.

    (Start date is a separate rule — a habit shows before its start so it can
    be backfilled, but only counts toward rates once started.)
    """
    return habit.archived_at is None or day < habit.archived_at.date()


async def set_archived(
    session: AsyncSession, habit: Habit, on: dt.date | None
) -> Habit:
    """Archive a habit as of local day `on`, or restore it (`on=None`).

    Archiving an already-archived habit keeps its original archive day. One
    whose challenge is over is archived as of the day after the challenge. A
    restored habit goes to the end of the list (its old slot may be long gone
    after other reorders).
    """
    if on is None:
        if habit.archived_at is not None:
            max_order = await session.scalar(select(func.max(Habit.order)))
            habit.order = (max_order or 0) + 1
        habit.archived_at = None
    elif habit.archived_at is None:
        if habit.challenge_end is not None:
            on = min(on, habit.challenge_end + dt.timedelta(days=1))
        habit.archived_at = dt.datetime.combine(on, dt.time.min, tzinfo=dt.UTC)
    session.add(habit)
    await session.commit()
    await session.refresh(habit)
    return habit


async def get_habit(session: AsyncSession, habit_id: str) -> Habit | None:
    """Return one habit by id, or None if it doesn't exist."""
    return await session.get(Habit, habit_id)


async def all_done_counts(session: AsyncSession) -> dict[str, dict[dt.date, int]]:
    """Load every completion once, grouped as {habit_id: {date: count}}.

    Single query — keeps the habit-list endpoint O(1) queries regardless of how
    many habits exist.
    """
    result = await session.execute(
        select(Completion.habit_id, Completion.date, Completion.count)
    )
    grouped: dict[str, dict[dt.date, int]] = defaultdict(dict)
    for habit_id, date, count in result.all():
        grouped[habit_id][date] = count
    return grouped


async def create_habit(
    session: AsyncSession, data: HabitCreate, started_on: dt.date
) -> Habit:
    """Create a habit, appending it after existing ones (max order + 1).

    `started_on` is the user's *local* today. It's stored as that day at UTC
    midnight — the same convention as a start-date edit — so `created_at.date()`
    is always the local start day. (Stamping UTC "now" would put a habit made
    late at night, or early morning east of UTC, on the wrong day.)
    """
    max_order = await session.scalar(select(func.max(Habit.order)))
    fields = data.model_dump()
    fields["days"] = _days_mask(fields["days"], fields["period"])
    until = fields.pop("challenge_until")
    if until is not None and data.period == "day":
        fields["challenge_start"], fields["challenge_end"] = started_on, until
    habit = Habit(
        **fields,
        order=(max_order or 0) + 1,
        created_at=dt.datetime.combine(started_on, dt.time.min, tzinfo=dt.UTC),
    )
    session.add(habit)
    await session.commit()
    await session.refresh(habit)
    return habit


async def update_habit(
    session: AsyncSession, habit: Habit, data: HabitUpdate, today: dt.date
) -> Habit:
    """Apply a partial update to an existing habit.

    `started_on` is wire-only — it maps onto `created_at`'s date (the field
    that actually gates a day's completion rate; see completions.set_count).
    Moving it forward drops any progress logged before the new date, since
    those days would otherwise be stranded before the habit "existed".
    """
    fields = data.model_dump(exclude_unset=True)
    started_on = fields.pop("started_on", None)
    if started_on is not None:
        habit.created_at = dt.datetime.combine(started_on, dt.time.min, tzinfo=dt.UTC)
        await session.execute(
            delete(Completion).where(
                and_(Completion.habit_id == habit.id, Completion.date < started_on)
            )
        )
    if "challenge_until" in fields:
        await _set_challenge(session, habit, fields.pop("challenge_until"), today)
    days = fields.pop("days", None)
    for field, value in fields.items():
        setattr(habit, field, value)
    if days is not None:
        habit.days = stats.list_to_days(days)
    if habit.period == "week":
        habit.days = stats.ALL_DAYS  # a weekly goal has no rest days
        await _set_challenge(session, habit, None, today)  # ...and no challenge
    session.add(habit)
    await session.commit()
    await session.refresh(habit)
    return habit


async def _set_challenge(
    session: AsyncSession, habit: Habit, until: dt.date | None, today: dt.date
) -> None:
    """Set the challenge's last day, or end it (`None`). Doesn't commit.

    Once a challenge is over its later days don't count (see `all_pauses`). If
    the habit then goes on, the days in between become a real pause, so waiting
    to decide never costs the streak — except days that were logged anyway,
    which count.
    """
    if until == habit.challenge_end:
        return
    over = habit.challenge_end is not None and habit.challenge_end < today
    if over:
        logged = set(
            (
                await session.execute(
                    select(Completion.date).where(
                        Completion.habit_id == habit.id,
                        Completion.date > habit.challenge_end,
                    )
                )
            ).scalars()
        )
        day = first = habit.challenge_end + dt.timedelta(days=1)
        while day <= today:
            if day == today or day in logged:
                if first < day:
                    end = day - dt.timedelta(days=1)
                    session.add(HabitPause(habit_id=habit.id, start=first, end=end))
                first = day + dt.timedelta(days=1)
            day += dt.timedelta(days=1)
    if until is None:
        habit.challenge_start = None
    elif over or habit.challenge_start is None:
        habit.challenge_start = today
    habit.challenge_end = until


async def reorder_habits(session: AsyncSession, data: HabitReorder) -> None:
    """Persist a new display order: each habit's `order` becomes its list index.

    Ids not found are ignored; habits absent from the list keep their old order
    (they simply sort after the reordered ones on the next fetch).
    """
    result = await session.execute(select(Habit).where(Habit.id.in_(data.ids)))
    by_id = {h.id: h for h in result.scalars().all()}
    for index, habit_id in enumerate(data.ids):
        habit = by_id.get(habit_id)
        if habit is not None:
            habit.order = index
    await session.commit()


async def delete_habit(session: AsyncSession, habit: Habit) -> None:
    """Delete a habit forever (its completions cascade away)."""
    await session.delete(habit)
    await session.commit()


async def all_pauses(
    session: AsyncSession, today: dt.date
) -> dict[str, list[stats.Pause]]:
    """Every pause, grouped as {habit_id: [(start, end), ...]} oldest first.

    A challenge that is over adds one from the day after its end through
    `today`: nothing is due any more, so those days mustn't count as missed
    anywhere (rings, streaks, statistics, review) while the user hasn't yet
    chosen to keep going or finish.
    """
    result = await session.execute(
        select(HabitPause.habit_id, HabitPause.start, HabitPause.end).order_by(
            HabitPause.start
        )
    )
    grouped: dict[str, list[stats.Pause]] = defaultdict(list)
    for habit_id, start, end in result.all():
        grouped[habit_id].append((start, end))
    over = await session.execute(
        select(Habit.id, Habit.challenge_end).where(
            Habit.challenge_end < today, Habit.archived_at.is_(None)
        )
    )
    for habit_id, end in over.all():
        grouped[habit_id].append((end + dt.timedelta(days=1), today))
        grouped[habit_id].sort()
    return grouped


async def _pause_covering(
    session: AsyncSession, habit_id: str, day: dt.date
) -> HabitPause | None:
    result = await session.execute(
        select(HabitPause).where(
            HabitPause.habit_id == habit_id,
            HabitPause.start <= day,
            HabitPause.end >= day,
        )
    )
    return result.scalars().first()


async def pause(
    session: AsyncSession, habit: Habit, today: dt.date, until: dt.date
) -> None:
    """Pause from today through `until` (inclusive). If already paused, the
    current pause just gets the new end day."""
    current = await _pause_covering(session, habit.id, today)
    if current is None:
        session.add(HabitPause(habit_id=habit.id, start=today, end=until))
    else:
        current.end = until
        session.add(current)
    await session.commit()


async def resume(session: AsyncSession, habit: Habit, today: dt.date) -> None:
    """End the current pause: today counts again. A pause that started today
    is removed entirely. Not paused → nothing changes."""
    current = await _pause_covering(session, habit.id, today)
    if current is None:
        return
    if current.start >= today:
        await session.delete(current)
    else:
        current.end = today - dt.timedelta(days=1)
        session.add(current)
    await session.commit()
