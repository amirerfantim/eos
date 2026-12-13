"""Export everything to a Backup; import a Backup by *adding* to the data.

Import never deletes or overwrites: each habit in the file becomes a new habit
unless one with the same name and start day already exists (then it's
skipped), so importing the same file twice doesn't duplicate anything. The
whole import is one transaction — all of it lands, or none of it.
"""

import csv
import datetime as dt
import io
from collections import defaultdict

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.features.backup.schemas import Backup, HabitBackup, ImportResult
from app.features.habits import stats
from app.models import Completion, DayMood, DayNote, Habit, HabitPause, Settings


def _midnight(day: dt.date) -> dt.datetime:
    return dt.datetime.combine(day, dt.time.min, tzinfo=dt.UTC)


async def export_backup(session: AsyncSession) -> Backup:
    habits = list(
        (await session.execute(select(Habit).order_by(Habit.order))).scalars()
    )
    counts: dict[str, list] = defaultdict(list)
    for c in (
        await session.execute(select(Completion).order_by(Completion.date))
    ).scalars():
        counts[c.habit_id].append({"date": c.date, "count": c.count})
    notes: dict[str, list] = defaultdict(list)
    for n in (await session.execute(select(DayNote).order_by(DayNote.date))).scalars():
        notes[n.habit_id].append({"date": n.date, "text": n.text})
    pauses: dict[str, list] = defaultdict(list)
    for p in (
        await session.execute(select(HabitPause).order_by(HabitPause.start))
    ).scalars():
        pauses[p.habit_id].append({"start": p.start, "end": p.end})
    moods = (await session.execute(select(DayMood).order_by(DayMood.date))).scalars()
    settings = await session.get(Settings, "default")
    return Backup(
        exported_at=dt.datetime.now(dt.UTC),
        timezone=settings.timezone if settings else None,
        habits=[
            HabitBackup(
                name=h.name,
                icon=h.icon,
                color=h.color,
                target=h.target,
                period=h.period,  # type: ignore[arg-type]
                unit=h.unit,
                days=stats.days_to_list(h.days),
                order=h.order,
                started_on=h.created_at.date(),
                archived_on=h.archived_at.date() if h.archived_at else None,
                completions=counts[h.id],
                notes=notes[h.id],
                pauses=pauses[h.id],
                challenge={"start": h.challenge_start, "end": h.challenge_end}
                if h.challenge_start and h.challenge_end
                else None,
            )
            for h in habits
        ],
        moods=[{"date": m.date, "mood": m.mood} for m in moods],
    )


def to_csv(backup: Backup) -> str:
    """One row per habit-day with a count or a note — for spreadsheets.

    Starts with a UTF-8 BOM so Excel reads non-English names and emoji
    correctly (without it, Excel assumes a legacy encoding).
    """
    out = io.StringIO()
    out.write("\ufeff")
    w = csv.writer(out)
    w.writerow(
        ["habit", "date", "count", "target", "period", "unit", "note", "archived"]
    )
    for h in backup.habits:
        by_day: dict[dt.date, list] = {}
        for c in h.completions:
            by_day.setdefault(c.date, [0, ""])[0] = c.count
        for n in h.notes:
            by_day.setdefault(n.date, [0, ""])[1] = n.text
        for day in sorted(by_day):
            count, note = by_day[day]
            w.writerow(
                [
                    h.name,
                    day.isoformat(),
                    count,
                    h.target,
                    h.period,
                    h.unit or "",
                    note,
                    "yes" if h.archived_on else "",
                ]
            )
    return out.getvalue()


async def import_backup(session: AsyncSession, backup: Backup) -> ImportResult:
    existing = {
        (h.name, h.created_at.date())
        for h in (await session.execute(select(Habit))).scalars()
    }
    next_order = ((await session.scalar(select(func.max(Habit.order)))) or 0) + 1
    imported, skipped, n_counts, n_notes = 0, [], 0, 0
    try:
        for hb in sorted(backup.habits, key=lambda h: h.order):
            if (hb.name, hb.started_on) in existing:
                skipped.append(hb.name)
                continue
            existing.add((hb.name, hb.started_on))
            challenge = hb.challenge if hb.period == "day" else None
            habit = Habit(
                name=hb.name,
                icon=hb.icon,
                color=hb.color,
                target=hb.target,
                period=hb.period,
                unit=hb.unit,
                days=stats.ALL_DAYS
                if hb.period == "week"
                else stats.list_to_days(hb.days),
                order=next_order,
                created_at=_midnight(hb.started_on),
                archived_at=_midnight(hb.archived_on) if hb.archived_on else None,
                challenge_start=challenge.start if challenge else None,
                challenge_end=challenge.end if challenge else None,
            )
            next_order += 1
            session.add(habit)
            await session.flush()  # assigns habit.id
            for c in hb.completions:
                session.add(Completion(habit_id=habit.id, date=c.date, count=c.count))
            for n in hb.notes:
                session.add(
                    DayNote(habit_id=habit.id, date=n.date, text=n.text.strip())
                )
            for p in hb.pauses:
                session.add(HabitPause(habit_id=habit.id, start=p.start, end=p.end))
            imported += 1
            n_counts += len(hb.completions)
            n_notes += len(hb.notes)
        # A day that already has a mood keeps it.
        have = set((await session.execute(select(DayMood.date))).scalars())
        new_moods = [m for m in backup.moods if m.date not in have]
        session.add_all(DayMood(date=m.date, mood=m.mood) for m in new_moods)
        await session.commit()
    except Exception:
        await session.rollback()
        raise
    return ImportResult(
        imported=imported,
        skipped=skipped,
        completions=n_counts,
        notes=n_notes,
        moods=len(new_moods),
    )
