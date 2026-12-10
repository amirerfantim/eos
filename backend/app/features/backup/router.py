"""Backup routes: download everything (JSON or CSV), and import a JSON backup."""

import datetime as dt

from fastapi import APIRouter, Response

from app.common.deps import SessionDep
from app.features.backup import service
from app.features.backup.schemas import Backup, ImportResult

router = APIRouter(prefix="/backup", tags=["backup"])


def _attachment(name: str) -> dict[str, str]:
    return {"Content-Disposition": f'attachment; filename="{name}"'}


@router.get("/export", response_model=Backup)
async def export_json(session: SessionDep) -> Response:
    """A full backup (all habits, archived too, with counts and notes)."""
    backup = await service.export_backup(session)
    name = f"eos-backup-{dt.date.today().isoformat()}.json"
    return Response(
        backup.model_dump_json(indent=2),
        media_type="application/json",
        headers=_attachment(name),
    )


@router.get("/export.csv")
async def export_csv(session: SessionDep) -> Response:
    """One row per habit-day with a count or a note, for spreadsheets."""
    backup = await service.export_backup(session)
    name = f"eos-{dt.date.today().isoformat()}.csv"
    return Response(
        service.to_csv(backup),
        media_type="text/csv; charset=utf-8",
        headers=_attachment(name),
    )


@router.post("/import", response_model=ImportResult)
async def import_json(backup: Backup, session: SessionDep) -> ImportResult:
    """Add the habits from a backup. Never deletes or overwrites; a habit with
    the same name and start day as an existing one is skipped. The file is
    validated as a whole first (422 on any problem) and lands all-or-nothing."""
    return await service.import_backup(session, backup)
