"""Wire shapes for the statistics endpoint. Rates are 0..1 or null (no data)."""

import datetime as dt

from sqlmodel import SQLModel


class PeriodRate(SQLModel):
    start: dt.date  # week's Monday or month's 1st
    rate: float | None


class WeekdayRate(SQLModel):
    weekday: int  # 0 = Monday … 6 = Sunday
    rate: float | None
    days: int  # habit-days behind the rate


class DayRate(SQLModel):
    date: dt.date
    rate: float | None  # None when no habit counted that day


class BestMonth(SQLModel):
    month: dt.date  # 1st of the month
    met: int


class RateSeries(SQLModel):
    rate_30d: float | None  # last 30 completed days
    rate_all: float | None  # every completed day
    weekly: list[PeriodRate]  # last 26 ISO weeks, oldest first
    monthly: list[PeriodRate]  # last 12 months, oldest first
    # Mon..Sun. Daily goals only — a weekly goal isn't judged per day. None
    # for a weekly-goal habit.
    weekdays: list[WeekdayRate] | None


class HabitStats(RateSeries):
    id: str
    name: str
    icon: str
    color: str
    target: int
    period: str
    unit: str | None
    archived_at: dt.datetime | None
    started_on: dt.date
    total_count: int  # every logged count, all time
    met: int  # met periods (days or weeks), all time
    current_streak: int
    best_streak: int
    best_month: BestMonth | None


class StatsOverview(SQLModel):
    today: dt.date
    overall: RateSeries
    # Every day from the 1st of the month 11 months ago through today (today
    # included, in progress) — the all-habits year view.
    year: list[DayRate]
    habits: list[HabitStats]  # display order: active first, then archived
