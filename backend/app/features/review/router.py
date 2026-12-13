"""HTTP route for the weekly review: one finished week (Mon-Sun) at a glance.

The math is the statistics screen's (stats/calc.py), so a week reads the same
in both places.
"""

import datetime as dt

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select

from app.common.deps import SessionDep
from app.common.time import today_in
from app.features.habits import service as habits_service
from app.features.habits import stats as streaks
from app.features.review.schemas import (
    ReviewDay,
    ReviewHabit,
    ReviewNote,
    WeekReview,
)
from app.features.settings import service as settings_service
from app.features.stats import calc
from app.features.stats.schemas import DayRate
from app.models import DayNote, Habit

router = APIRouter(prefix="/review", tags=["review"])

WEEK = dt.timedelta(weeks=1)


def _within(
    credits: dict[dt.date, float], start: dt.date, end: dt.date
) -> dict[dt.date, float]:
    return {d: c for d, c in credits.items() if start <= d <= end}


def _habit(
    h: Habit, data: calc.HabitData, week: list[dt.date], settled: dict[dt.date, float]
) -> ReviewHabit:
    counts = [data.counts.get(d, 0) for d in week]
    if h.period == "week":
        due = 1 if settled else 0
        met = 1 if due and sum(counts) >= h.target else 0
    else:
        due = len(settled)
        met = sum(data.counts.get(d, 0) >= h.target for d in settled)
    # As it stood when the week was over: later progress is left out, and a
    # miss on Sunday has ended the streak.
    until_sunday = {d: c for d, c in data.counts.items() if d <= week[-1]}
    _, _, streak, _ = streaks.compute_stats(
        until_sunday,
        week[-1] + calc.ONE_DAY,
        h.target,
        h.period,
        h.days,
        data.pauses,
        with_best=False,
    )
    return ReviewHabit(
        id=h.id,
        name=h.name,
        icon=h.icon,
        color=h.color,
        target=h.target,
        period=h.period,
        unit=h.unit,
        rate=calc.rate(settled.values()),
        met=met,
        due=due,
        streak=streak,
        days=[
            ReviewDay(date=d, count=c, due=d in settled)
            for d, c in zip(week, counts, strict=True)
        ],
    )


@router.get("/week", response_model=WeekReview)
async def week_review(
    session: SessionDep,
    start: dt.date | None = Query(
        default=None,
        description="The week's Monday. Defaults to the last finished week.",
    ),
) -> WeekReview:
    """How one finished week went: day rates, each habit, streaks and notes."""
    app_settings = await settings_service.get_or_create(session)
    today = today_in(app_settings.timezone)
    latest = calc.monday(today) - WEEK
    start = start or latest
    if start.weekday() != 0:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="`start` must be a Monday"
        )
    if start > latest:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="That week isn't over yet"
        )
    week = [start + dt.timedelta(days=i) for i in range(7)]
    end = week[-1]

    habits = await habits_service.list_habits(session)
    grouped = await habits_service.all_done_counts(session)
    paused = await habits_service.all_pauses(session, today)
    data = {h.id: calc.HabitData.of(h, grouped, paused) for h in habits}

    settled = {
        hid: _within(calc.settled_credits(d, end), start, end)
        for hid, d in data.items()
    }
    before = [
        _within(
            calc.settled_credits(d, start - calc.ONE_DAY),
            start - WEEK,
            start - calc.ONE_DAY,
        )
        for d in data.values()
    ]
    rings = [_within(calc.day_credits(d, end), start, end) for d in data.values()]
    shown = [
        h
        for h in habits
        if data[h.id].start <= end
        and (data[h.id].archived is None or data[h.id].archived > start)
    ]
    notes = (
        await session.execute(
            select(DayNote)
            .where(DayNote.date >= start, DayNote.date <= end)
            .order_by(DayNote.date)
        )
    ).scalars()
    names = {h.id for h in shown}

    return WeekReview(
        start=start,
        end=end,
        earliest=min([calc.monday(d.start) for d in data.values()] + [latest]),
        latest=latest,
        rate=calc.rate(c for cs in settled.values() for c in cs.values()),
        previous_rate=calc.rate(c for cs in before for c in cs.values()),
        days=[
            DayRate(date=d, rate=r) for d, r in calc.bucketed(rings, week, lambda d: d)
        ],
        habits=[_habit(h, data[h.id], week, settled[h.id]) for h in shown],
        notes=[
            ReviewNote(habit_id=n.habit_id, date=n.date, text=n.text)
            for n in notes
            if n.habit_id in names
        ],
    )
