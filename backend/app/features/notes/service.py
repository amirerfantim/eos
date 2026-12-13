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


SEPARATOR = "\n\n"


def merge(stored: str | None, replaces: str | None, text: str) -> str:
    """The note to keep when `text` is written over `stored`.

    `replaces` is the note the writer saw for that day ("" = none). A write
    made offline can arrive when the stored note is one the writer never saw;
    then both are kept, the new one below. Sending the same write again
    changes nothing (queued writes are resent). `None` = plain overwrite.
    """
    if stored is None or replaces is None or stored == replaces:
        return text
    if text and (stored == text or stored.endswith(SEPARATOR + text)):
        return stored  # already here
    if replaces and stored.endswith(SEPARATOR + replaces):
        # An edit of the part this writer added to a note they never saw.
        seen_by_others = stored.removesuffix(SEPARATOR + replaces)
        return seen_by_others + SEPARATOR + text if text else seen_by_others
    if not text:
        return stored  # never delete a note the writer didn't see
    return stored + SEPARATOR + text


async def set_note(
    session: AsyncSession,
    habit_id: str,
    day: dt.date,
    text: str,
    replaces: str | None = None,
) -> DayNote | None:
    """Set (or, with empty text, delete) the note for a habit's day.

    Idempotent; returns the stored note, or None when there is none. With
    `replaces`, a note the writer never saw is kept (see `merge`).
    """
    text = text.strip()
    replaces = replaces.strip() if replaces is not None else None
    where = and_(DayNote.habit_id == habit_id, DayNote.date == day)
    note = await session.scalar(select(DayNote).where(where))
    if note is None and text:
        note = DayNote(habit_id=habit_id, date=day, text=text)
        session.add(note)
        try:
            await session.commit()
        except IntegrityError:
            # A concurrent write inserted first — write over that row instead.
            await session.rollback()
            note = await session.scalar(select(DayNote).where(where))
            if note is None:  # pragma: no cover — vanished again; give up cleanly
                raise
        else:
            await session.refresh(note)
            return note
    if note is None:
        return None

    merged = merge(note.text, replaces, text)
    if not merged:
        await session.execute(delete(DayNote).where(where))
        await session.commit()
        return None
    if merged != note.text:
        note.text, note.updated_at = merged, dt.datetime.now(dt.UTC)
        await session.commit()
        await session.refresh(note)
    return note
