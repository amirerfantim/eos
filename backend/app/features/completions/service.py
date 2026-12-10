"""Business logic for habit completions (progress toward a day's goal)."""

import datetime as dt

from sqlalchemy import and_, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Completion, Habit


async def set_count(
    session: AsyncSession, habit_id: str, day: dt.date, count: int
) -> int:
    """Set how many times a habit was done on `day` (absolute, idempotent).

    count <= 0 removes the row entirely (a day with no progress). Returns the
    stored count (0 if the row was removed). Relies on the (habit_id, date)
    unique constraint to stay a single row per day under concurrent writes.

    Logging progress on a day earlier than the habit's start moves the start
    date back to that day, so the habit begins counting toward rates from then.
    """
    if count > 0:
        habit = await session.get(Habit, habit_id)
        if habit is not None and day < habit.created_at.date():
            habit.created_at = dt.datetime.combine(day, dt.time.min, tzinfo=dt.UTC)
            session.add(habit)
            await session.commit()

    if count <= 0:
        await session.execute(
            delete(Completion).where(
                and_(Completion.habit_id == habit_id, Completion.date == day)
            )
        )
        await session.commit()
        return 0

    existing = await session.scalar(
        select(Completion).where(
            and_(Completion.habit_id == habit_id, Completion.date == day)
        )
    )
    if existing is not None:
        existing.count = count
        session.add(existing)
        await session.commit()
        return count

    session.add(Completion(habit_id=habit_id, date=day, count=count))
    try:
        await session.commit()
    except IntegrityError:
        # A concurrent request inserted first — apply our count on top.
        await session.rollback()
        row = await session.scalar(
            select(Completion).where(
                and_(Completion.habit_id == habit_id, Completion.date == day)
            )
        )
        if row is not None:
            row.count = count
            session.add(row)
            await session.commit()
    return count


async def list_counts(
    session: AsyncSession,
    habit_id: str,
    date_from: dt.date | None = None,
    date_to: dt.date | None = None,
) -> list[tuple[dt.date, int]]:
    """Return (date, count) for each day a habit had progress, oldest first.

    Powers the contribution heatmap: the client shades each day by how far it
    got toward the goal, so it needs the count, not just "had a row".
    """
    query = select(Completion.date, Completion.count).where(
        Completion.habit_id == habit_id
    )
    if date_from is not None:
        query = query.where(Completion.date >= date_from)
    if date_to is not None:
        query = query.where(Completion.date <= date_to)
    query = query.order_by(Completion.date)
    result = await session.execute(query)
    return [(d, c) for d, c in result.all()]
