"""Pausing a habit: paused days are like rest days — left out of rates
(rings, summary, stats) and they neither extend nor break a streak. A week
touched by a pause is skipped unless its goal was met anyway."""

import datetime as dt

import pytest
from sqlalchemy import select

from app.features.habits import router as habits_router
from app.models import HabitPause
from tests.conftest import TODAY

D = dt.timedelta(days=1)


def iso(d: dt.date) -> str:
    return d.isoformat()


async def add_pause(session_factory, habit_id: str, start: dt.date, end: dt.date):
    """A pause in the past (the API only starts pauses today)."""
    async with session_factory() as s:
        s.add(HabitPause(habit_id=habit_id, start=start, end=end))
        await s.commit()


async def done(client, habit_id, *days, count=1):
    for d in days:
        r = await client.put(
            f"/habits/{habit_id}/completions/{iso(d)}", json={"count": count}
        )
        assert r.status_code == 204


async def start_on(client, habit_id, day: dt.date):
    r = await client.patch(f"/habits/{habit_id}", json={"started_on": iso(day)})
    assert r.status_code == 200


async def test_pause_and_resume_today(client, make_habit):
    h = await make_habit()
    r = await client.post(
        f"/habits/{h['id']}/pause", json={"until": iso(TODAY + 6 * D)}
    )
    assert r.status_code == 200
    body = r.json()
    assert body["paused_today"] is True and body["paused_until"] == iso(TODAY + 6 * D)
    assert body["pauses"] == [{"start": iso(TODAY), "end": iso(TODAY + 6 * D)}]

    listed = (await client.get("/habits")).json()[0]
    assert listed["paused_today"] is True
    # A later day inside the pause, and a day after it.
    on = (await client.get("/habits", params={"on": iso(TODAY + 6 * D)})).json()[0]
    assert on["paused_today"] is True
    after = (await client.get("/habits", params={"on": iso(TODAY + 7 * D)})).json()[0]
    assert after["paused_today"] is False and after["paused_until"] is None

    # Pausing again just moves the end.
    r = await client.post(
        f"/habits/{h['id']}/pause", json={"until": iso(TODAY + 2 * D)}
    )
    assert r.json()["pauses"] == [{"start": iso(TODAY), "end": iso(TODAY + 2 * D)}]

    # Resume on the day it started → the pause is gone entirely.
    r = await client.post(f"/habits/{h['id']}/resume")
    assert r.status_code == 200
    assert r.json()["paused_today"] is False and r.json()["pauses"] == []
    # Resume again is harmless.
    assert (await client.post(f"/habits/{h['id']}/resume")).status_code == 200


async def test_resume_keeps_the_past_part(client, make_habit, monkeypatch):
    h = await make_habit()
    await start_on(client, h["id"], TODAY - 10 * D)
    # Pause started three days ago.
    monkeypatch.setattr(habits_router, "today_in", lambda _tz: TODAY - 3 * D)
    await client.post(f"/habits/{h['id']}/pause", json={"until": iso(TODAY + 5 * D)})
    monkeypatch.setattr(habits_router, "today_in", lambda _tz: TODAY)
    assert (await client.get("/habits")).json()[0]["paused_today"] is True

    r = await client.post(f"/habits/{h['id']}/resume")
    assert r.json()["paused_today"] is False
    assert r.json()["pauses"] == [{"start": iso(TODAY - 3 * D), "end": iso(TODAY - D)}]


@pytest.mark.parametrize(
    ("until", "detail"),
    [
        (TODAY - D, "The pause can't end before today"),
        (TODAY + 365 * D, "A pause can last at most 365 days"),
    ],
)
async def test_pause_limits(client, make_habit, until, detail):
    h = await make_habit()
    r = await client.post(f"/habits/{h['id']}/pause", json={"until": iso(until)})
    assert r.status_code == 400 and r.json()["detail"] == detail
    # One day short of a year is fine.
    ok = await client.post(
        f"/habits/{h['id']}/pause", json={"until": iso(TODAY + 364 * D)}
    )
    assert ok.status_code == 200


async def test_pause_missing_or_archived(client, make_habit):
    assert (
        await client.post("/habits/nope/pause", json={"until": iso(TODAY)})
    ).status_code == 404
    assert (await client.post("/habits/nope/resume")).status_code == 404
    h = await make_habit()
    await client.post(f"/habits/{h['id']}/archive")
    r = await client.post(f"/habits/{h['id']}/pause", json={"until": iso(TODAY)})
    assert r.status_code == 400


async def test_archive_and_restore_while_paused(client, make_habit):
    h = await make_habit()
    await client.post(f"/habits/{h['id']}/pause", json={"until": iso(TODAY + 3 * D)})
    archived = (await client.post(f"/habits/{h['id']}/archive")).json()
    assert archived["paused_today"] is True  # the pause is kept with the history
    restored = (await client.post(f"/habits/{h['id']}/restore")).json()
    assert restored["paused_today"] is True


async def test_delete_removes_pauses(client, make_habit, session_factory):
    h = await make_habit()
    await client.post(f"/habits/{h['id']}/pause", json={"until": iso(TODAY + 3 * D)})
    assert (await client.delete(f"/habits/{h['id']}")).status_code == 204
    async with session_factory() as s:
        assert (await s.execute(select(HabitPause))).first() is None


async def test_paused_days_do_not_break_or_extend_a_streak(
    client, make_habit, session_factory
):
    h = await make_habit()
    await start_on(client, h["id"], TODAY - 20 * D)
    # Done 10..6 days ago, paused 5..1 days ago, done today.
    await done(client, h["id"], *[TODAY - i * D for i in range(6, 11)], TODAY)
    await add_pause(session_factory, h["id"], TODAY - 5 * D, TODAY - D)
    habit = (await client.get("/habits")).json()[0]
    assert habit["current_streak"] == 6 and habit["best_streak"] == 6

    # Progress logged on a paused day is kept but doesn't extend the streak.
    await done(client, h["id"], TODAY - 3 * D)
    habit = (await client.get("/habits")).json()[0]
    assert habit["current_streak"] == 6 and habit["best_streak"] == 6

    # Without the pause, the gap would break it.
    async with session_factory() as s:
        for p in (await s.execute(select(HabitPause))).scalars():
            await s.delete(p)
        await s.commit()
    habit = (await client.get("/habits")).json()[0]
    assert habit["current_streak"] == 1 and habit["best_streak"] == 5


async def test_best_streak_walks_across_a_pause_and_rest_days(
    client, make_habit, session_factory
):
    # Mon/Wed/Fri habit. TODAY is Thu 2026-12-10.
    h = await make_habit(days=[0, 2, 4])
    await start_on(client, h["id"], dt.date(2026, 11, 1))
    met = [dt.date(2026, 11, d) for d in (2, 4, 6)]  # Mon Wed Fri
    met += [dt.date(2026, 11, d) for d in (16, 18)]  # Mon Wed (after a pause)
    await done(client, h["id"], *met)
    await add_pause(
        session_factory, h["id"], dt.date(2026, 11, 7), dt.date(2026, 11, 15)
    )
    habit = (await client.get("/habits")).json()[0]
    assert habit["best_streak"] == 5
    # Fri 11-20 missed → current streak is 0 (it broke after the pause).
    assert habit["current_streak"] == 0


async def test_summary_leaves_paused_days_out(client, make_habit, session_factory):
    a = await make_habit(name="A")
    b = await make_habit(name="B")
    for h in (a, b):
        await start_on(client, h["id"], TODAY - 5 * D)
    await add_pause(session_factory, a["id"], TODAY - 3 * D, TODAY - 2 * D)
    await done(client, b["id"], TODAY - 3 * D)
    days = (
        await client.get(
            "/habits/summary",
            params={"from": iso(TODAY - 4 * D), "to": iso(TODAY - 1 * D)},
        )
    ).json()
    totals = {d["date"]: (d["total"], d["done"]) for d in days}
    assert totals[iso(TODAY - 4 * D)] == (2, 0)
    assert totals[iso(TODAY - 3 * D)] == (1, 1)  # only B counts; B done → 100%
    assert totals[iso(TODAY - 2 * D)] == (1, 0)
    assert totals[iso(TODAY - D)] == (2, 0)


async def test_stats_leave_paused_days_out_and_match_the_summary(
    client, make_habit, session_factory
):
    a = await make_habit(name="A")
    w = await make_habit(name="W", period="week", target=2)
    for h in (a, w):
        await start_on(client, h["id"], TODAY - 20 * D)
    await done(client, a["id"], *[TODAY - i * D for i in range(1, 21) if i % 2])
    await done(client, w["id"], TODAY - 12 * D)
    await add_pause(session_factory, a["id"], TODAY - 8 * D, TODAY - 3 * D)
    await add_pause(session_factory, w["id"], TODAY - 9 * D, TODAY - 7 * D)

    stats = (await client.get("/stats")).json()
    year = {d["date"]: d["rate"] for d in stats["year"]}
    summary = (
        await client.get(
            "/habits/summary", params={"from": iso(TODAY - 20 * D), "to": iso(TODAY)}
        )
    ).json()
    for day in summary:
        expected = round(day["progress"] / day["total"], 4) if day["total"] else None
        assert year[day["date"]] == expected, day

    # Habit A: 20 days, 6 paused → 14 habit-days; done on odd days, of which
    # the paused span holds 3, 5, 7 → 10 - 3 = 7 met of 14.
    stats_a = next(h for h in stats["habits"] if h["name"] == "A")
    assert stats_a["rate_all"] == 0.5


def test_weekly_partly_paused_week():
    from app.features.habits.stats import compute_stats

    # Weeks starting Mon 11-16, 11-23, 11-30, 12-07. TODAY Thu 12-10.
    counts = {dt.date(2026, 11, 17): 2, dt.date(2026, 12, 1): 2}
    pause = [(dt.date(2026, 11, 26), dt.date(2026, 11, 28))]  # Thu–Sat of 11-23
    # Week of 11-23 not met but paused → skipped, so 11-16 and 11-30 join up.
    _, _, current, best = compute_stats(counts, TODAY, 2, "week", pauses=pause)
    assert (current, best) == (2, 2)
    # Without the pause the unmet week breaks the run.
    _, _, current, best = compute_stats(counts, TODAY, 2, "week")
    assert (current, best) == (1, 1)
    # A paused week that was met anyway counts.
    counts[dt.date(2026, 11, 24)] = 2
    _, _, current, best = compute_stats(counts, TODAY, 2, "week", pauses=pause)
    assert (current, best) == (3, 3)
