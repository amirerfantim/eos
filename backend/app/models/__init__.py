"""SQLModel table definitions (the database schema).

All table models live here so that:
- Alembic can import one module to discover the full `SQLModel.metadata`.
- Cross-model relationships (Habit ↔ Completion) resolve without circular imports.

API request/response shapes live separately in each feature's `schemas.py`.
"""

import datetime as dt
from uuid import uuid4

from sqlmodel import Field, Relationship, SQLModel, UniqueConstraint


def _uuid() -> str:
    """Generate a random 32-char hex UUID used as a primary key."""
    return uuid4().hex


class Habit(SQLModel, table=True):
    """A habit the user wants to perform (usually daily)."""

    id: str = Field(default_factory=_uuid, primary_key=True)
    name: str
    color: str  # hex string, e.g. "#f59e0b" — drives the card's glow/gradient
    icon: str  # emoji, e.g. "💧"
    order: int = Field(default=0, index=True)  # manual sort position
    created_at: dt.datetime = Field(default_factory=lambda: dt.datetime.now(dt.UTC))
    # Set when archived (that local day at UTC midnight); NULL = active. An
    # archived habit leaves the list from that day on but keeps its history and
    # still counts toward earlier days' rates.
    archived_at: dt.datetime | None = Field(default=None)

    # Goal: complete the habit `target` times per `period`. target=1/day is the
    # classic binary "done today". `unit` is a display label for the count
    # (e.g. "glasses", "minutes"); None renders as "times".
    target: int = Field(default=1)
    period: str = Field(default="day")  # "day" | "week"
    unit: str | None = Field(default=None)
    # Daily goals only: which weekdays are scheduled, as a Mon=bit0 … Sun=bit6
    # mask (127 = every day). Other days are rest days (see habits/stats.py).
    days: int = Field(default=127)
    # Optional challenge (daily goals only): a stretch of days, inclusive, with
    # a finish line. Both set or both NULL. Days after the end don't count until
    # the user keeps the habit going or finishes it (see habits/service.py).
    challenge_start: dt.date | None = Field(default=None)
    challenge_end: dt.date | None = Field(default=None)

    # Deleting a habit removes its completion history and notes (cascade).
    completions: list["Completion"] = Relationship(
        back_populates="habit",
        sa_relationship_kwargs={"cascade": "all, delete-orphan"},
    )
    notes: list["DayNote"] = Relationship(
        back_populates="habit",
        sa_relationship_kwargs={"cascade": "all, delete-orphan"},
    )
    pauses: list["HabitPause"] = Relationship(
        back_populates="habit",
        sa_relationship_kwargs={"cascade": "all, delete-orphan"},
    )


class Completion(SQLModel, table=True):
    """A single day on which a habit was completed.

    One row per (habit, day). Presence of a row == "done that day". The unique
    constraint makes marking idempotent and prevents duplicates.
    """

    __table_args__ = (
        UniqueConstraint("habit_id", "date", name="uq_completion_habit_date"),
    )

    id: str = Field(default_factory=_uuid, primary_key=True)
    habit_id: str = Field(foreign_key="habit.id", index=True)
    date: dt.date = Field(index=True)  # the local calendar day it was completed
    count: int = Field(default=1)  # times done that day (progress toward target)

    habit: Habit = Relationship(back_populates="completions")


class DayNote(SQLModel, table=True):
    """A short note on one habit's day ("5 km, felt easy").

    Separate from Completion so clearing a day's count never loses its note,
    and a note can exist on a day with no progress. One per (habit, day).
    """

    __table_args__ = (
        UniqueConstraint("habit_id", "date", name="uq_daynote_habit_date"),
    )

    id: str = Field(default_factory=_uuid, primary_key=True)
    habit_id: str = Field(foreign_key="habit.id", index=True)
    date: dt.date
    text: str
    updated_at: dt.datetime = Field(default_factory=lambda: dt.datetime.now(dt.UTC))

    habit: Habit = Relationship(back_populates="notes")


class HabitPause(SQLModel, table=True):
    """A stretch of days a habit is paused (holiday, sick week), inclusive.

    Paused days are like rest days: they don't count toward rates and neither
    extend nor break a streak. Past pauses are kept, so history stays right.
    """

    __tablename__ = "habit_pause"

    id: str = Field(default_factory=_uuid, primary_key=True)
    habit_id: str = Field(foreign_key="habit.id", index=True)
    start: dt.date
    end: dt.date

    habit: Habit = Relationship(back_populates="pauses")


class DayMood(SQLModel, table=True):
    """How a whole day felt, 1 (awful) … 5 (great). One per day, not per habit."""

    __tablename__ = "day_mood"

    date: dt.date = Field(primary_key=True)
    mood: int


class User(SQLModel, table=True):
    """The account that may sign in. Eos is single-user: exactly one row,
    made from the command line (`python -m app.cli create-user`); there is no
    sign-up endpoint. Habits aren't tied to a user — the whole app is theirs.
    """

    __tablename__ = "app_user"  # "user" is reserved in Postgres

    id: str = Field(default_factory=_uuid, primary_key=True)
    email: str = Field(unique=True, index=True)  # stored lower-cased
    password_hash: str  # scrypt, self-describing (see auth/security.py)
    created_at: dt.datetime = Field(default_factory=lambda: dt.datetime.now(dt.UTC))


class AuthSession(SQLModel, table=True):
    """A signed-in device. The cookie holds a random token; only its SHA-256
    is stored, so a leaked database can't be replayed as a login."""

    __tablename__ = "auth_session"

    id: str = Field(primary_key=True)  # sha256 hex of the cookie token
    user_id: str = Field(foreign_key="app_user.id", index=True)
    created_at: dt.datetime = Field(default_factory=lambda: dt.datetime.now(dt.UTC))
    expires_at: dt.datetime


class Settings(SQLModel, table=True):
    """Singleton application settings.

    For the single-user local build there is exactly one row (id="default").
    When multi-user auth arrives, `timezone` moves onto a per-user row instead.
    """

    id: str = Field(default="default", primary_key=True)
    # IANA timezone name (e.g. "Asia/Tehran"). Used to compute "today" so that
    # streaks flip at the user's local midnight, not UTC.
    timezone: str = Field(default="UTC")
