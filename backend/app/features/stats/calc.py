"""Statistics math — pure functions, no database.

The unit everywhere is a **habit-day**: one habit on one day, counted only from
its start day and before its archive day (the same rule as the date-strip
rings). Each habit-day earns partial credit, 0..1:

- daily goal:  min(1, that day's count / target)
- weekly goal: min(1, the ISO week's count so far / target)

That is exactly the ring's `goal_fraction`, so a day's rate (the year view)
equals the day summary's `progress / total`. A **rate** over a span is
Σ credit / Σ habit-days, using *settled* credit (see `settled_credits`: a
weekly goal's days carry the week's final credit). Rates cover completed days
only (up to yesterday); today is still in progress.
"""

import datetime as dt
from collections import defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field

from app.models import Habit

ONE_DAY = dt.timedelta(days=1)


def monday(day: dt.date) -> dt.date:
    return day - dt.timedelta(days=day.weekday())


def month_start(day: dt.date) -> dt.date:
    return day.replace(day=1)


def add_months(day: dt.date, n: int) -> dt.date:
    """First of the month `n` months after `day`'s month."""
    m = day.year * 12 + (day.month - 1) + n
    return dt.date(m // 12, m % 12 + 1, 1)


@dataclass
class HabitData:
    start: dt.date
    archived: dt.date | None  # first day it no longer counts, or None
    target: int
    period: str  # "day" | "week"
    counts: dict[dt.date, int] = field(default_factory=dict)
    days: int = 0b1111111  # scheduled weekdays (daily goals), Mon = bit 0
    pauses: list[tuple[dt.date, dt.date]] = field(default_factory=list)

    @classmethod
    def of(
        cls,
        habit: Habit,
        counts: dict[str, dict[dt.date, int]],
        pauses: dict[str, list[tuple[dt.date, dt.date]]],
    ) -> "HabitData":
        """From a habit row plus the per-habit counts and pauses."""
        return cls(
            start=habit.created_at.date(),
            archived=habit.archived_at.date() if habit.archived_at else None,
            target=habit.target,
            period=habit.period,
            counts=counts.get(habit.id, {}),
            days=habit.days,
            pauses=pauses.get(habit.id, []),
        )

    def paused(self, day: dt.date) -> bool:
        return any(a <= day <= b for a, b in self.pauses)

    def scheduled(self, day: dt.date) -> bool:
        """Whether `day` is a habit-day: not a rest day, not paused."""
        if self.paused(day):
            return False
        return self.period == "week" or bool(self.days >> day.weekday() & 1)


def day_credits(h: HabitData, until: dt.date) -> dict[dt.date, float]:
    """Credit for each habit-day from the start through `until` (inclusive),
    stopping before the archive day. Rest days (daily goals) and paused days
    aren't habit-days (they're left out, like on the rings)."""
    end = until if h.archived is None else min(until, h.archived - ONE_DAY)
    target = max(1, h.target)
    out: dict[dt.date, float] = {}
    week, week_sum = None, 0
    day = h.start
    while day <= end:
        count = h.counts.get(day, 0)
        if h.period == "week":
            if monday(day) != week:
                week, week_sum = monday(day), 0
            week_sum += count  # progress on a paused day still adds up
            if not h.paused(day):
                out[day] = min(1.0, week_sum / target)
        elif h.scheduled(day):
            out[day] = min(1.0, count / target)
        day += ONE_DAY
    return out


def settled_credits(h: HabitData, until: dt.date) -> dict[dt.date, float]:
    """Like `day_credits`, but a weekly goal's days all carry the week's final
    credit (or, for the unfinished week, its credit so far through `until`).

    Used for rates over spans: a met week reads as 100%, not as the average of
    its rising week-to-date credit (which would cap a week met on Friday at
    ~71%). Daily goals are unchanged.
    """
    credits = day_credits(h, until)
    if h.period != "week":
        return credits
    week_end: dict[dt.date, float] = {}
    for day in sorted(credits):  # last day seen per week = its settled credit
        week_end[monday(day)] = credits[day]
    return {day: week_end[monday(day)] for day in credits}


def rate(credits: Iterable[float]) -> float | None:
    """Mean credit, or None when there are no habit-days."""
    total = n = 0
    for c in credits:
        total += c
        n += 1
    return round(total / n, 4) if n else None


def bucketed(
    per_habit: list[dict[dt.date, float]],
    buckets: list[dt.date],
    key: Callable[[dt.date], dt.date],
) -> list[tuple[dt.date, float | None]]:
    """Rate per bucket (e.g. week or month start), pooling all given habits."""
    sums: dict[dt.date, list[float]] = defaultdict(lambda: [0.0, 0])
    for credits in per_habit:
        for day, c in credits.items():
            s = sums[key(day)]
            s[0] += c
            s[1] += 1
    return [
        (b, round(sums[b][0] / sums[b][1], 4) if sums[b][1] else None) for b in buckets
    ]


def by_weekday(per_habit: list[dict[dt.date, float]]) -> list[tuple[float | None, int]]:
    """(rate, habit-days) for Mon..Sun, pooling the given habits."""
    sums = [[0.0, 0] for _ in range(7)]
    for credits in per_habit:
        for day, c in credits.items():
            sums[day.weekday()][0] += c
            sums[day.weekday()][1] += 1
    return [(round(s / n, 4) if n else None, n) for s, n in sums]


def met_periods(h: HabitData) -> list[dt.date]:
    """Dates of met periods: scheduled days for a daily goal (a rest day done
    anyway isn't a met goal); for a weekly goal, each met week dated by its
    Thursday (ISO rule — the month holding most of it)."""
    target = max(1, h.target)
    if h.period == "week":
        weeks: dict[dt.date, int] = defaultdict(int)
        for day, c in h.counts.items():
            weeks[monday(day)] += c
        return sorted(w + dt.timedelta(days=3) for w, c in weeks.items() if c >= target)
    return sorted(d for d, c in h.counts.items() if c >= target and h.scheduled(d))


def best_month(met: list[dt.date]) -> tuple[dt.date, int] | None:
    """Month with the most met periods (latest wins a tie)."""
    per: dict[dt.date, int] = defaultdict(int)
    for d in met:
        per[month_start(d)] += 1
    if not per:
        return None
    return max(per.items(), key=lambda kv: (kv[1], kv[0]))
