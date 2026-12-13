"""Wire shapes for the weekly review. Rates are 0..1 or null (nothing due)."""

import datetime as dt

from sqlmodel import SQLModel

from app.features.stats.schemas import DayRate


class ReviewDay(SQLModel):
    date: dt.date
    count: int
    # Whether the habit counted that day: started, not archived, not a rest or
    # paused day. A day that wasn't due can't be missed.
    due: bool


class ReviewHabit(SQLModel):
    id: str
    name: str
    icon: str
    color: str
    target: int
    period: str
    unit: str | None
    rate: float | None  # null: off all week (paused, or only rest days)
    # Daily goal: days met out of days due. Weekly goal: 1 or 0 out of 1.
    met: int
    due: int
    streak: int  # days (or weeks) in a row at the end of this week
    days: list[ReviewDay]  # Mon..Sun


class ReviewNote(SQLModel):
    habit_id: str
    date: dt.date
    text: str


class WeekReview(SQLModel):
    start: dt.date  # Monday
    end: dt.date  # Sunday
    earliest: dt.date  # first and last weeks that can be reviewed (Mondays)
    latest: dt.date
    rate: float | None
    previous_rate: float | None  # the week before
    days: list[DayRate]  # Mon..Sun, same numbers as the date-strip rings
    habits: list[ReviewHabit]  # everything active at some point that week
    notes: list[ReviewNote]  # oldest first
