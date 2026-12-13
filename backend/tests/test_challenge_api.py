"""Challenges: a habit with a finish line. Days after the end must not count
anywhere until the user decides to keep going or to finish."""

import datetime as dt

from app.features.habits import router as habits_router
from app.features.review import router as review_router
from app.features.stats import router as stats_router
from tests.conftest import TODAY

D = dt.timedelta(days=1)


def iso(d: dt.date) -> str:
    return d.isoformat()


def travel(monkeypatch, day: dt.date):
    for r in (habits_router, stats_router, review_router):
        monkeypatch.setattr(r, "today_in", lambda _tz: day)


async def done(client, hid, *days):
    for d in days:
        r = await client.put(f"/habits/{hid}/completions/{iso(d)}", json={"count": 1})
        assert r.status_code == 204


async def get(client, **params):
    return (await client.get("/habits", params=params)).json()[0]


async def patch(client, hid, **body):
    return await client.patch(f"/habits/{hid}", json=body)


async def summary(client, day):
    r = await client.get("/habits/summary", params={"from": iso(day), "to": iso(day)})
    return r.json()[0]


async def finished(client, make_habit, monkeypatch, days=5, after=3):
    """A `days`-day challenge from TODAY (first 4 done), seen `after` days later."""
    h = await make_habit(challenge_until=iso(TODAY + (days - 1) * D))
    await done(client, h["id"], *[TODAY + i * D for i in range(4)])
    now = TODAY + (days - 1 + after) * D
    travel(monkeypatch, now)
    return h["id"], TODAY + (days - 1) * D, now


async def test_create_and_tally(client, make_habit):
    h = await make_habit(challenge_until=iso(TODAY + 29 * D))
    assert h["challenge"] == {
        "start": iso(TODAY),
        "end": iso(TODAY + 29 * D),
        "met": 0,
        "due": 1,
    }
    await done(client, h["id"], TODAY)
    assert (await get(client))["challenge"]["met"] == 1
    later = await get(client, on=iso(TODAY + 4 * D))
    assert (later["challenge"]["met"], later["challenge"]["due"]) == (1, 5)
    assert (await make_habit(name="Plain"))["challenge"] is None


async def test_rest_and_paused_days_are_not_due(client, make_habit):
    # Thu Dec 10 … Wed Dec 16, weekdays only, paused Thu + Fri → Mon, Tue, Wed.
    h = await make_habit(challenge_until=iso(TODAY + 6 * D), days=[0, 1, 2, 3, 4])
    await client.post(f"/habits/{h['id']}/pause", json={"until": iso(TODAY + D)})
    assert (await get(client, on=iso(TODAY + 6 * D)))["challenge"]["due"] == 3


async def test_validation(client, make_habit):
    body = {"name": "x", "color": "#8b5cf6", "icon": "x"}
    for bad in (TODAY - D, TODAY + 366 * D):
        r = await client.post("/habits", json={**body, "challenge_until": iso(bad)})
        assert r.status_code == 400
    h = await make_habit(challenge_until=iso(TODAY))  # one day is fine
    assert (
        await patch(client, h["id"], challenge_until=iso(TODAY - D))
    ).status_code == 400


async def test_editing_keeps_the_start(client, make_habit, monkeypatch):
    h = await make_habit(challenge_until=iso(TODAY + 6 * D))
    travel(monkeypatch, TODAY + 2 * D)
    r = await patch(client, h["id"], name="New name")
    assert r.json()["challenge"]["end"] == iso(TODAY + 6 * D)
    r = await patch(client, h["id"], challenge_until=iso(TODAY + 20 * D))
    assert r.json()["challenge"]["start"] == iso(TODAY)
    r = await patch(client, h["id"], challenge_until=None)
    assert r.json()["challenge"] is None and r.json()["pauses"] == []
    r = await patch(client, h["id"], challenge_until=iso(TODAY + 9 * D))
    assert r.json()["challenge"]["start"] == iso(TODAY + 2 * D)  # a new one


async def test_weekly_goals_have_none(client, make_habit):
    h = await make_habit(period="week", target=3, challenge_until=iso(TODAY + 6 * D))
    assert h["challenge"] is None
    h = await make_habit(name="Run", challenge_until=iso(TODAY + 6 * D))
    r = await patch(client, h["id"], period="week", target=3)
    assert r.json()["challenge"] is None


async def test_nothing_is_due_after_the_end(client, make_habit, monkeypatch):
    hid, end, now = await finished(client, make_habit, monkeypatch)
    h = await get(client)
    assert (h["challenge"]["met"], h["challenge"]["due"]) == (4, 5)
    assert h["paused_today"] is True
    # The last day still counts (as missed); later ones count nowhere.
    assert (await summary(client, end))["total"] == 1
    for d in (end + D, now - D, now):
        assert (await summary(client, d))["total"] == 0
    s = (await client.get("/stats")).json()
    assert s["overall"]["rate_all"] == 0.8  # 4 of 5
    year = {d["date"]: d["rate"] for d in s["year"]}
    assert year[iso(end)] == 0 and year[iso(end + D)] is None
    # The review of that week: Mon 14 was the last day, the rest is not due.
    travel(monkeypatch, TODAY + 11 * D)  # Mon Dec 21
    w = (await client.get("/review/week")).json()
    assert w["habits"][0]["due"] == 1


async def test_keep_going_never_costs_the_streak(client, make_habit, monkeypatch):
    h = await make_habit(challenge_until=iso(TODAY + 2 * D))
    await done(client, h["id"], TODAY, TODAY + D, TODAY + 2 * D)
    now = TODAY + 7 * D
    travel(monkeypatch, now)
    await done(client, h["id"], TODAY + 5 * D)  # logged anyway
    r = (await patch(client, h["id"], challenge_until=None)).json()
    assert r["challenge"] is None and r["paused_today"] is False
    assert r["pauses"] == [
        {"start": iso(TODAY + 3 * D), "end": iso(TODAY + 4 * D)},
        {"start": iso(TODAY + 6 * D), "end": iso(TODAY + 6 * D)},
    ]
    assert r["current_streak"] == 4
    await done(client, h["id"], now)
    assert (await get(client))["current_streak"] == 5


async def test_keep_going_the_next_day_adds_no_pause(client, make_habit, monkeypatch):
    hid, _, _ = await finished(client, make_habit, monkeypatch, after=1)
    r = (await patch(client, hid, challenge_until=None)).json()
    assert r["pauses"] == [] and r["scheduled_today"] is True


async def test_finish_archives_from_the_day_after(client, make_habit, monkeypatch):
    hid, end, _ = await finished(client, make_habit, monkeypatch)
    r = (await client.post(f"/habits/{hid}/archive")).json()
    assert r["archived_at"][:10] == iso(end + D)
    assert (r["challenge"]["met"], r["challenge"]["due"]) == (4, 5)
    assert (await client.get("/habits")).json() == []
    assert (await summary(client, end))["total"] == 1
    assert (await client.get("/stats")).json()["overall"]["rate_all"] == 0.8
    # Restored: it asks again, and still nothing counts as missed.
    r = (await client.post(f"/habits/{hid}/restore")).json()
    assert r["paused_today"] is True


async def test_archiving_early_is_unchanged(client, make_habit):
    h = await make_habit(challenge_until=iso(TODAY + 6 * D))
    r = (await client.post(f"/habits/{h['id']}/archive")).json()
    assert r["archived_at"][:10] == iso(TODAY)


async def test_backup_round_trip(client, make_habit):
    h = await make_habit(challenge_until=iso(TODAY + 6 * D))
    data = (await client.get("/backup/export")).json()
    assert data["habits"][0]["challenge"] == {
        "start": iso(TODAY),
        "end": iso(TODAY + 6 * D),
    }
    await client.delete(f"/habits/{h['id']}")
    assert (await client.post("/backup/import", json=data)).status_code == 200
    assert (await get(client))["challenge"]["end"] == iso(TODAY + 6 * D)
    # A file from before challenges existed.
    del data["habits"][0]["challenge"]
    data["habits"][0]["name"] = "Old"
    r = await client.post("/backup/import", json=data)
    assert r.status_code == 200 and r.json()["imported"] == 1
