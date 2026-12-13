"""HTTP routes for the day's mood: one face per day, 1 (awful) … 5 (great)."""

import datetime as dt

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.common.deps import SessionDep
from app.common.time import today_in
from app.features.habits import service as habits_service
from app.features.mood import insights
from app.features.settings import service as settings_service
from app.features.stats import calc
from app.models import DayMood

router = APIRouter(prefix="/mood", tags=["mood"])


class MoodRead(BaseModel):
    date: dt.date
    mood: int


class MoodWrite(BaseModel):
    mood: int | None = Field(ge=1, le=5, description="null clears the day")


class HabitMood(BaseModel):
    id: str
    name: str
    icon: str
    color: str
    done: float  # average mood on days it was done
    not_done: float  # ... and on days it was due but not done
    done_days: int
    not_done_days: int


class MoodInsights(BaseModel):
    days: int  # finished days with a mood
    needed: int  # days needed before habits are compared
    habits: list[HabitMood]  # biggest lift first


@router.get("", response_model=list[MoodRead])
async def list_moods(session: SessionDep) -> list[MoodRead]:
    """Every day with a mood, oldest first."""
    rows = await session.execute(select(DayMood).order_by(DayMood.date))
    return [MoodRead(date=m.date, mood=m.mood) for m in rows.scalars()]


@router.get("/insights", response_model=MoodInsights)
async def mood_insights(session: SessionDep) -> MoodInsights:
    """Average mood with and without each habit, over finished days."""
    app_settings = await settings_service.get_or_create(session)
    today = today_in(app_settings.timezone)
    yesterday = today - calc.ONE_DAY
    rows = await session.execute(select(DayMood).where(DayMood.date <= yesterday))
    moods = {m.date: m.mood for m in rows.scalars()}
    out: list[tuple[float, HabitMood]] = []
    if len(moods) >= insights.MIN_DAYS:
        grouped = await habits_service.all_done_counts(session)
        paused = await habits_service.all_pauses(session, today)
        for h in await habits_service.list_habits(session):
            data = calc.HabitData.of(h, grouped, paused)
            c = insights.compare(data, moods, yesterday)
            if c is not None:
                item = HabitMood(
                    id=h.id,
                    name=h.name,
                    icon=h.icon,
                    color=h.color,
                    done=c.done,
                    not_done=c.not_done,
                    done_days=c.done_days,
                    not_done_days=c.not_done_days,
                )
                out.append((c.difference, item))
    out.sort(key=lambda x: x[0], reverse=True)
    return MoodInsights(
        days=len(moods), needed=insights.MIN_DAYS, habits=[item for _, item in out]
    )


@router.put("/{day}", status_code=status.HTTP_204_NO_CONTENT)
async def set_mood(day: dt.date, payload: MoodWrite, session: SessionDep) -> None:
    """Set the mood for `day`, or clear it with null. Idempotent."""
    app_settings = await settings_service.get_or_create(session)
    # A day of slack: the device may already be in tomorrow (travel).
    if day > today_in(app_settings.timezone) + calc.ONE_DAY:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="That day hasn't happened yet"
        )
    row = await session.get(DayMood, day)
    if payload.mood is None:
        if row is not None:
            await session.delete(row)
            await session.commit()
        return
    if row is None:
        session.add(DayMood(date=day, mood=payload.mood))
        try:
            await session.commit()
            return
        except IntegrityError:
            # A concurrent write inserted first — write over that row instead.
            await session.rollback()
            row = await session.get(DayMood, day)
            if row is None:  # pragma: no cover — cleared again meanwhile
                return
    row.mood = payload.mood
    await session.commit()
