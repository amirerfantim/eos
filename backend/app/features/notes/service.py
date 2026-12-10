"""Business logic for day notes (one short note per habit per day)."""

import datetime as dt

from sqlalchemy import and_, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import DayNote


async def list_notes(
    session: AsyncSession,
    habit_id: str,
    date_from: dt.date | None = None,
    date_to: dt.date | None = None,
) -> list[DayNote]:
    """A habit's notes in [from, to], newest day first."""
    query = select(DayNote).where(DayNote.habit_id == habit_id)
    if date_from is not None:
        query = query.where(DayNote.date >= date_from)
    if date_to is not None:
        query = query.where(DayNote.date <= date_to)
    result = await session.execute(query.order_by(DayNote.date.desc()))
    return list(result.scalars().all())


async def set_note(
    session: AsyncSession, habit_id: str, day: dt.date, text: str
) -> DayNote | None:
    """Set (or, with empty text, delete) the note for a habit's day.

    Idempotent; returns the stored note, or None when it was cleared.
    """
    text = text.strip()
    where = and_(DayNote.habit_id == habit_id, DayNote.date == day)
    if not text:
        await session.execute(delete(DayNote).where(where))
        await session.commit()
        return None

    now = dt.datetime.now(dt.UTC)
    note = await session.scalar(select(DayNote).where(where))
    if note is None:
        note = DayNote(habit_id=habit_id, date=day, text=text, updated_at=now)
        session.add(note)
        try:
            await session.commit()
        except IntegrityError:
            # A concurrent write inserted first — update that row instead.
            await session.rollback()
            note = await session.scalar(select(DayNote).where(where))
            if note is None:  # pragma: no cover — vanished again; give up cleanly
                raise
            note.text, note.updated_at = text, now
            await session.commit()
    else:
        note.text, note.updated_at = text, now
        await session.commit()
    await session.refresh(note)
    return note
