"""HTTP routes for day notes: /habits/{habit_id}/notes[/{day}]."""

import datetime as dt

from fastapi import APIRouter, HTTPException, Query, Response, status
from pydantic import BaseModel, Field

from app.common.deps import SessionDep
from app.features.habits import service as habits_service
from app.features.notes import service

router = APIRouter(prefix="/habits/{habit_id}/notes", tags=["notes"])

# The app's own editor stops at 500; two notes merged into one (see
# service.merge) can be longer and must still be editable.
MAX_LEN = 4000


class NoteRead(BaseModel):
    date: dt.date
    text: str


class NoteWrite(BaseModel):
    """The note's text; empty (after trimming) deletes the day's note.

    `replaces`: the note the writer saw for that day, "" for none. If another
    one is stored by now, both are kept. Left out → plain overwrite.
    """

    text: str = Field(max_length=MAX_LEN)
    replaces: str | None = None


async def _ensure_habit(session: SessionDep, habit_id: str) -> None:
    if await habits_service.get_habit(session, habit_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Habit not found")


@router.get("", response_model=list[NoteRead])
async def list_notes(
    habit_id: str,
    session: SessionDep,
    date_from: dt.date | None = Query(default=None, alias="from"),
    date_to: dt.date | None = Query(default=None, alias="to"),
) -> list[NoteRead]:
    """A habit's notes, newest day first (`from`/`to` optional)."""
    await _ensure_habit(session, habit_id)
    notes = await service.list_notes(session, habit_id, date_from, date_to)
    return [NoteRead(date=n.date, text=n.text) for n in notes]


@router.put(
    "/{day}",
    response_model=NoteRead,
    responses={204: {"description": "Note cleared (empty text)"}},
)
async def set_note(
    habit_id: str, day: dt.date, payload: NoteWrite, session: SessionDep
) -> NoteRead | Response:
    """Set the note for `day`; empty text deletes it (→ 204). Idempotent."""
    await _ensure_habit(session, habit_id)
    note = await service.set_note(
        session, habit_id, day, payload.text, payload.replaces
    )
    if note is None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return NoteRead(date=note.date, text=note.text)
