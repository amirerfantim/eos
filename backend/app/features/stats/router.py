"""HTTP route for statistics: one read-only overview the stats screen renders.

All numbers are computed here from the same rules as the rings (see calc.py),
so the screen and the date strip always agree.
"""

import datetime as dt

from fastapi import APIRouter

from app.common.deps import SessionDep
from app.common.time import today_in
from app.features.habits import service as habits_service
from app.features.habits import stats as streaks
from app.features.settings import service as settings_service
from app.features.stats import calc
from app.features.stats.schemas import (
    BestMonth,
    DayRate,
    HabitStats,
    PeriodRate,
    RateSeries,
    StatsOverview,
    WeekdayRate,
)

router = APIRouter(prefix="/stats", tags=["stats"])

WEEKS = 26
MONTHS = 12


def _series(
    credits: list[dict[dt.date, float]], today: dt.date, with_weekdays: bool
) -> RateSeries:
    """Rate series over completed days (through yesterday)."""
    this_week, this_month = calc.monday(today), calc.month_start(today)
    weeks = [this_week - dt.timedelta(weeks=WEEKS - 1 - i) for i in range(WEEKS)]
    months = [calc.add_months(this_month, i - (MONTHS - 1)) for i in range(MONTHS)]
    cutoff = today - dt.timedelta(days=30)
    return RateSeries(
        rate_30d=calc.rate(c for cs in credits for d, c in cs.items() if d >= cutoff),
        rate_all=calc.rate(c for cs in credits for c in cs.values()),
        weekly=[
            PeriodRate(start=s, rate=r)
            for s, r in calc.bucketed(credits, weeks, calc.monday)
        ],
        monthly=[
            PeriodRate(start=s, rate=r)
            for s, r in calc.bucketed(credits, months, calc.month_start)
        ],
        weekdays=[
            WeekdayRate(weekday=i, rate=r, days=n)
            for i, (r, n) in enumerate(calc.by_weekday(credits))
        ]
        if with_weekdays
        else None,
    )


@router.get("", response_model=StatsOverview)
async def stats_overview(session: SessionDep) -> StatsOverview:
    """Completion rates over time, best weekdays, per-habit totals and records,
    and a year of day rates — for every habit, archived ones included."""
    app_settings = await settings_service.get_or_create(session)
    today = today_in(app_settings.timezone)
    yesterday = today - calc.ONE_DAY

    habits = await habits_service.list_habits(session)
    habits.sort(key=lambda h: (h.archived_at is not None, h.order))
    grouped = await habits_service.all_done_counts(session)
    paused = await habits_service.all_pauses(session)

    data = {
        h.id: calc.HabitData(
            start=h.created_at.date(),
            archived=h.archived_at.date() if h.archived_at else None,
            target=h.target,
            period=h.period,
            counts=grouped.get(h.id, {}),
            days=h.days,
            pauses=paused.get(h.id, []),
        )
        for h in habits
    }
    done = {hid: calc.settled_credits(d, yesterday) for hid, d in data.items()}
    daily_only = [done[h.id] for h in habits if h.period == "day"]

    overall = _series(list(done.values()), today, with_weekdays=False)
    overall.weekdays = [
        WeekdayRate(weekday=i, rate=r, days=n)
        for i, (r, n) in enumerate(calc.by_weekday(daily_only))
    ]

    # Year view: every day, today included.
    first = calc.add_months(calc.month_start(today), -(MONTHS - 1))
    with_today = [calc.day_credits(d, today) for d in data.values()]
    days = [first + dt.timedelta(days=i) for i in range((today - first).days + 1)]
    year = [
        DayRate(date=day, rate=r)
        for day, r in calc.bucketed(with_today, days, lambda d: d)
    ]

    per_habit: list[HabitStats] = []
    for h in habits:
        d = data[h.id]
        met = calc.met_periods(d)
        best = calc.best_month(met)
        _, _, current, best_streak = streaks.compute_stats(
            d.counts, today, h.target, h.period, h.days, d.pauses
        )
        series = _series([done[h.id]], today, with_weekdays=h.period == "day")
        per_habit.append(
            HabitStats(
                **series.model_dump(),
                id=h.id,
                name=h.name,
                icon=h.icon,
                color=h.color,
                target=h.target,
                period=h.period,
                unit=h.unit,
                archived_at=h.archived_at,
                started_on=d.start,
                total_count=sum(d.counts.values()),
                met=len(met),
                current_streak=current,
                best_streak=best_streak,
                best_month=BestMonth(month=best[0], met=best[1]) if best else None,
            )
        )

    return StatsOverview(today=today, overall=overall, year=year, habits=per_habit)
