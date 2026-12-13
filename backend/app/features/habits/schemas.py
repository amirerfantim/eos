"""API schemas for the habits feature.

Separate from the `Habit` table model so the wire format can evolve
independently of storage (e.g. computed stats fields that aren't columns).
"""

import datetime as dt
from typing import Literal

from pydantic import Field, field_validator
from sqlmodel import SQLModel


class HabitBase(SQLModel):
    """Fields common to create and update."""

    name: str = Field(min_length=1, max_length=100)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")  # hex color
    icon: str = Field(min_length=1, max_length=16)  # emoji
    # Goal: do it `target` times per `period`. unit is a display label ("glasses",
    # "minutes"); None → "times". target=1/day is the classic binary habit.
    target: int = Field(default=1, ge=1, le=999)
    period: Literal["day", "week"] = "day"
    unit: str | None = Field(default=None, max_length=24)
    # Scheduled weekdays for a daily goal, 0 = Monday … 6 = Sunday (default:
    # every day). Ignored for weekly goals (always every day).
    days: list[int] = Field(default_factory=lambda: list(range(7)), min_length=1)

    @field_validator("days")
    @classmethod
    def _valid_days(cls, v: list[int]) -> list[int]:
        return _check_days(v)


def _check_days(v: list[int]) -> list[int]:
    if any(d < 0 or d > 6 for d in v):
        raise ValueError("days must be weekday numbers 0 (Mon) … 6 (Sun)")
    out = sorted(set(v))
    if not out:
        raise ValueError("at least one day must be scheduled")
    return out


class HabitCreate(HabitBase):
    """Payload to create a habit."""

    # Make it a challenge from today through this day. Ignored for weekly goals.
    challenge_until: dt.date | None = None


class HabitReorder(SQLModel):
    """New display order: habit ids listed front-to-back."""

    ids: list[str] = Field(min_length=1)


class HabitUpdate(SQLModel):
    """Partial update — every field optional; only provided ones change."""

    name: str | None = Field(default=None, min_length=1, max_length=100)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    icon: str | None = Field(default=None, min_length=1, max_length=16)
    target: int | None = Field(default=None, ge=1, le=999)
    period: Literal["day", "week"] | None = None
    unit: str | None = Field(default=None, max_length=24)
    order: int | None = None
    days: list[int] | None = Field(default=None, min_length=1)
    # Moves the habit's start date directly (see habits.service.update_habit).
    # Can't be in the future. Moving it forward drops any completions logged
    # before the new date, since a habit can't have progress before it started.
    started_on: dt.date | None = None
    # The challenge's last day. A running challenge keeps its start, otherwise
    # it starts today; null ends it (the habit simply goes on).
    challenge_until: dt.date | None = None

    @field_validator("days")
    @classmethod
    def _valid_days(cls, v: list[int] | None) -> list[int] | None:
        return None if v is None else _check_days(v)


class HabitWithStats(HabitBase):
    """A habit enriched with computed progress stats for the UI."""

    id: str
    order: int
    created_at: dt.datetime
    archived_at: dt.datetime | None = None  # set → archived from that day on
    scheduled_today: bool = True  # False on a daily goal's rest day
    paused_today: bool = False  # the day is inside a pause
    paused_until: dt.date | None = None  # last day of that pause
    pauses: list["PauseRead"] = []  # every pause, oldest first
    done_today: bool  # current period's target met
    count_today: int  # progress within the current period (day or week)
    current_streak: int
    best_streak: int
    challenge: "ChallengeRead | None" = None


class ChallengeRead(SQLModel):
    """A challenge, as of the reckoned day."""

    start: dt.date
    end: dt.date  # inclusive
    met: int  # days done so far
    due: int  # days that counted so far (no rest or paused days)


class PauseRead(SQLModel):
    start: dt.date
    end: dt.date  # inclusive


class PauseCreate(SQLModel):
    """Pause from today through `until` (inclusive)."""

    until: dt.date


class DaySummary(SQLModel):
    """Per-day completion tally that powers the date-timeline rings.

    `done` = how many habits met their goal on that date; `total` = active
    habit count; `progress` = summed partial credit (each habit contributes
    min(1, count / target)). The ring fill is `progress / total`.
    """

    date: dt.date
    done: int
    total: int
    progress: float
