"""Backup file format (version 1). Everything needed to rebuild the data:
habits (archived too) with their goals, schedule, start/archive days, every
day's count, every note and every pause. IDs are not included — import makes
new ones."""

import datetime as dt
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

FORMAT = "eos-backup"
VERSION = 1


class DayCountIn(BaseModel):
    date: dt.date
    count: int = Field(ge=1, le=999)


class NoteIn(BaseModel):
    date: dt.date
    # Roomy: merged notes can pass the editor's limit (see notes/service.py).
    text: str = Field(min_length=1, max_length=20_000)


class PauseIn(BaseModel):
    start: dt.date
    end: dt.date

    @model_validator(mode="after")
    def _ordered(self) -> "PauseIn":
        if self.end < self.start:
            raise ValueError("a pause can't end before it starts")
        return self


class MoodIn(BaseModel):
    date: dt.date
    mood: int = Field(ge=1, le=5)


class HabitBackup(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    icon: str = Field(min_length=1, max_length=16)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    target: int = Field(default=1, ge=1, le=999)
    period: Literal["day", "week"] = "day"
    unit: str | None = Field(default=None, max_length=24)
    days: list[int] = Field(default_factory=lambda: list(range(7)), min_length=1)
    order: int = 0
    started_on: dt.date
    archived_on: dt.date | None = None
    completions: list[DayCountIn] = Field(default_factory=list, max_length=50_000)
    notes: list[NoteIn] = Field(default_factory=list, max_length=50_000)
    # Added later in version 1: older files simply have no pauses.
    pauses: list[PauseIn] = Field(default_factory=list, max_length=5_000)
    challenge: PauseIn | None = None  # its first and last day; added later too

    @field_validator("days")
    @classmethod
    def _days(cls, v: list[int]) -> list[int]:
        if any(d < 0 or d > 6 for d in v):
            raise ValueError("days must be weekday numbers 0 (Mon) … 6 (Sun)")
        return sorted(set(v))

    @field_validator("completions", "notes")
    @classmethod
    def _one_per_day(cls, v: list) -> list:
        seen = [x.date for x in v]
        if len(seen) != len(set(seen)):
            raise ValueError("at most one entry per day")
        return v


class Backup(BaseModel):
    format: Literal["eos-backup"] = FORMAT
    version: Literal[1] = VERSION
    exported_at: dt.datetime | None = None
    timezone: str | None = None
    habits: list[HabitBackup] = Field(max_length=2_000)
    # Added later in version 1: older files simply have none.
    moods: list[MoodIn] = Field(default_factory=list, max_length=50_000)

    @field_validator("moods")
    @classmethod
    def _one_mood_per_day(cls, v: list[MoodIn]) -> list[MoodIn]:
        if len(v) != len({m.date for m in v}):
            raise ValueError("at most one mood per day")
        return v


class ImportResult(BaseModel):
    imported: int  # habits created
    skipped: list[str]  # names already present (same name + start day)
    completions: int
    notes: int
    moods: int = 0  # days that had none yet
