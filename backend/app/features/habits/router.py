"""HTTP routes for habits.

Every habit is returned as `HabitWithStats` (habit fields + computed streak
info) so the UI has everything it needs in one call.
"""

import datetime as dt

from fastapi import APIRouter, HTTPException, Query, status

from app.common.deps import SessionDep
from app.common.time import today_in
from app.features.habits import service, stats
from app.features.habits.schemas import (
    ChallengeRead,
    DaySummary,
    HabitCreate,
    HabitReorder,
    HabitUpdate,
    HabitWithStats,
    PauseCreate,
    PauseRead,
)
from app.features.settings import service as settings_service
from app.models import Habit

router = APIRouter(prefix="/habits", tags=["habits"])


MAX_PAUSE_DAYS = 365
MAX_CHALLENGE_DAYS = 366


def _with_stats(
    habit: Habit,
    counts: dict[dt.date, int],
    today: dt.date,
    pauses: list[stats.Pause] | None = None,
) -> HabitWithStats:
    """Combine a habit row with its computed streak/progress stats."""
    pauses = pauses or []
    done_today, count_today, current, best = stats.compute_stats(
        counts, today, habit.target, habit.period, habit.days, pauses
    )
    covering = next((p for p in pauses if p[0] <= today <= p[1]), None)
    fields = habit.model_dump()
    fields["days"] = stats.days_to_list(habit.days)
    challenge = None
    if habit.challenge_start and habit.challenge_end:
        met, due = stats.challenge_tally(
            counts,
            max(habit.challenge_start, habit.created_at.date()),
            min(habit.challenge_end, today),
            habit.target,
            habit.days,
            pauses,
        )
        challenge = ChallengeRead(
            start=habit.challenge_start, end=habit.challenge_end, met=met, due=due
        )
    return HabitWithStats(
        **fields,
        scheduled_today=counts_on(habit, today),
        paused_today=covering is not None,
        paused_until=covering[1] if covering else None,
        pauses=[PauseRead(start=a, end=b) for a, b in pauses],
        done_today=done_today,
        count_today=count_today,
        current_streak=current,
        best_streak=best,
        challenge=challenge,
    )


def counts_on(habit: Habit, day: dt.date) -> bool:
    """Whether `day` is a scheduled day for the habit (weekly goals: always)."""
    return habit.period == "week" or stats.is_scheduled(habit.days, day)


def _check_challenge(until: dt.date | None, today: dt.date) -> None:
    if until is None:
        return
    if until < today:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="The challenge can't end before today"
        )
    if (until - today).days >= MAX_CHALLENGE_DAYS:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"A challenge can last at most {MAX_CHALLENGE_DAYS} days",
        )


async def _today(session: SessionDep) -> dt.date:
    """Resolve 'today' in the user's configured timezone."""
    app_settings = await settings_service.get_or_create(session)
    return today_in(app_settings.timezone)


@router.get("", response_model=list[HabitWithStats])
async def list_habits(
    session: SessionDep,
    on: dt.date | None = Query(
        default=None,
        description="Reckon stats as of this day (YYYY-MM-DD). Defaults to today.",
    ),
) -> list[HabitWithStats]:
    """List all habits with their stats, reckoned as of `on` (default today).

    Passing `on` lets the client time-travel: `count_today`/`done_today` and the
    streaks are all computed relative to that day, so the same habit list powers
    any date the user scrolls to.
    """
    today = await _today(session)
    reference = on or today
    habits = await service.list_habits(session)
    grouped = await service.all_done_counts(session)
    paused = await service.all_pauses(session, today)
    # Every habit is shown on every day so the user can backfill a habit into a
    # past day (which moves its start date back — see completions.set_count).
    # Whether a habit *counts* toward a day's rate is decided by the client and
    # the summary endpoint, both using each habit's start date.
    # Archived habits drop out from their archive day on, but still show on
    # earlier days (they were part of those days).
    return [
        _with_stats(h, grouped.get(h.id, {}), reference, paused.get(h.id))
        for h in habits
        if service.active_on(h, reference)
    ]


@router.get("/archived", response_model=list[HabitWithStats])
async def list_archived(session: SessionDep) -> list[HabitWithStats]:
    """Archived habits, most recently archived first, with stats as of today."""
    today = await _today(session)
    habits = [h for h in await service.list_habits(session) if h.archived_at]
    habits.sort(key=lambda h: h.archived_at, reverse=True)
    grouped = await service.all_done_counts(session)
    paused = await service.all_pauses(session, today)
    return [
        _with_stats(h, grouped.get(h.id, {}), today, paused.get(h.id)) for h in habits
    ]


# Newest-first so the tightest window loads first; capped to keep it cheap.
_MAX_SUMMARY_DAYS = 400


@router.get("/summary", response_model=list[DaySummary])
async def day_summaries(
    session: SessionDep,
    from_: dt.date = Query(alias="from", description="First day (inclusive)."),
    to: dt.date = Query(description="Last day (inclusive)."),
) -> list[DaySummary]:
    """Per-day completion tally over [from, to] for the date-timeline rings.

    Computed in memory from a single completions query, so a whole window costs
    one round-trip regardless of how many days it spans.
    """
    if to < from_:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="`to` precedes `from`")
    if (to - from_).days + 1 > _MAX_SUMMARY_DAYS:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"Range too wide (max {_MAX_SUMMARY_DAYS} days)",
        )

    habits = await service.list_habits(session)
    grouped = await service.all_done_counts(session)
    paused = await service.all_pauses(session, await _today(session))

    out: list[DaySummary] = []
    day = from_
    while day <= to:
        # Only habits that already existed on `day` count toward its ring, so a
        # historical day's total reflects the habits that existed then — not
        # today's (larger) set.
        existing = [
            h
            for h in habits
            if h.created_at.date() <= day
            and service.active_on(h, day)
            and counts_on(h, day)  # rest days don't count toward a day's rate
            and not stats.is_paused(paused.get(h.id, ()), day)  # nor paused ones
        ]
        done = 0
        progress = 0.0
        for h in existing:
            met, count, _, _ = stats.compute_stats(
                grouped.get(h.id, {}),
                day,
                h.target,
                h.period,
                h.days,
                paused.get(h.id, ()),
                with_best=False,
            )
            done += met
            progress += stats.goal_fraction(met, count, h.target)
        out.append(
            DaySummary(
                date=day, done=done, total=len(existing), progress=round(progress, 4)
            )
        )
        day += dt.timedelta(days=1)
    return out


@router.post("", response_model=HabitWithStats, status_code=status.HTTP_201_CREATED)
async def create_habit(payload: HabitCreate, session: SessionDep) -> HabitWithStats:
    """Create a new habit (starts with no completions)."""
    today = await _today(session)
    _check_challenge(payload.challenge_until, today)
    habit = await service.create_habit(session, payload, started_on=today)
    return _with_stats(habit, {}, today)


@router.put("/reorder", response_model=list[HabitWithStats])
async def reorder_habits(
    payload: HabitReorder, session: SessionDep
) -> list[HabitWithStats]:
    """Persist a new display order, then return the full list in that order.

    Declared before ``/{habit_id}`` so the literal ``reorder`` path wins.
    """
    await service.reorder_habits(session, payload)
    return await list_habits(session, on=None)


@router.patch("/{habit_id}", response_model=HabitWithStats)
async def update_habit(
    habit_id: str, payload: HabitUpdate, session: SessionDep
) -> HabitWithStats:
    """Update a habit's editable fields."""
    habit = await service.get_habit(session, habit_id)
    if habit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Habit not found")
    today = await _today(session)
    if payload.started_on is not None and payload.started_on > today:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Start date can't be in the future"
        )
    if payload.challenge_until != habit.challenge_end:  # unchanged is always fine
        _check_challenge(payload.challenge_until, today)
    updated = await service.update_habit(session, habit, payload, today)
    return await _one(session, updated, today)


async def _one(session: SessionDep, habit: Habit, today: dt.date) -> HabitWithStats:
    """One habit with its stats as of `today`."""
    grouped = await service.all_done_counts(session)
    paused = await service.all_pauses(session, today)
    return _with_stats(habit, grouped.get(habit.id, {}), today, paused.get(habit.id))


async def _get_or_404(session: SessionDep, habit_id: str) -> Habit:
    habit = await service.get_habit(session, habit_id)
    if habit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Habit not found")
    return habit


@router.post("/{habit_id}/archive", response_model=HabitWithStats)
async def archive_habit(habit_id: str, session: SessionDep) -> HabitWithStats:
    """Archive a habit from today on. Its history stays, and earlier days still
    count it. Idempotent: re-archiving keeps the first archive day. A finished
    challenge is archived as of the day after it ended."""
    habit = await _get_or_404(session, habit_id)
    today = await _today(session)
    habit = await service.set_archived(session, habit, today)
    return await _one(session, habit, today)


@router.post("/{habit_id}/restore", response_model=HabitWithStats)
async def restore_habit(habit_id: str, session: SessionDep) -> HabitWithStats:
    """Bring an archived habit back to the list (idempotent)."""
    habit = await _get_or_404(session, habit_id)
    today = await _today(session)
    habit = await service.set_archived(session, habit, None)
    return await _one(session, habit, today)


@router.post("/{habit_id}/pause", response_model=HabitWithStats)
async def pause_habit(
    habit_id: str, payload: PauseCreate, session: SessionDep
) -> HabitWithStats:
    """Pause from today through `until` (inclusive) — e.g. a holiday. Paused
    days are like rest days. Already paused → the pause gets the new end."""
    habit = await _get_or_404(session, habit_id)
    today = await _today(session)
    if habit.archived_at is not None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="An archived habit can't be paused"
        )
    if payload.until < today:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="The pause can't end before today"
        )
    if (payload.until - today).days >= MAX_PAUSE_DAYS:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"A pause can last at most {MAX_PAUSE_DAYS} days",
        )
    await service.pause(session, habit, today, payload.until)
    return await _one(session, habit, today)


@router.post("/{habit_id}/resume", response_model=HabitWithStats)
async def resume_habit(habit_id: str, session: SessionDep) -> HabitWithStats:
    """End the current pause; today counts again (idempotent)."""
    habit = await _get_or_404(session, habit_id)
    today = await _today(session)
    await service.resume(session, habit, today)
    return await _one(session, habit, today)


@router.delete("/{habit_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_habit(habit_id: str, session: SessionDep) -> None:
    """Delete a habit and all its completion history."""
    habit = await service.get_habit(session, habit_id)
    if habit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Habit not found")
    await service.delete_habit(session, habit)
