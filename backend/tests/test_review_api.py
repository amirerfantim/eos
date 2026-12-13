"""The weekly review: one finished week, in the same numbers as /stats."""

import datetime as dt

from tests.conftest import TODAY

# TODAY is Thu 2026-12-10, so the last finished week is Nov 30 - Dec 6.
MON = dt.date(2026, 11, 30)


async def _review(client, start=None) -> dict:
    r = await client.get("/review/week", params={"start": start} if start else None)
    assert r.status_code == 200, r.text
    return r.json()


async def _started(client, make_habit, start="2026-11-23", **kw) -> str:
    h = await make_habit(**kw)
    await client.patch(f"/habits/{h['id']}", json={"started_on": start})
    return h["id"]


async def _log(client, hid, counts: dict[str, int]):
    for day, count in counts.items():
        r = await client.put(f"/habits/{hid}/completions/{day}", json={"count": count})
        assert r.status_code == 204


def _by_name(review: dict) -> dict:
    return {h["name"]: h for h in review["habits"]}


async def test_empty(client):
    r = await _review(client)
    assert (r["start"], r["end"]) == ("2026-11-30", "2026-12-06")
    assert r["earliest"] == r["latest"] == "2026-11-30"
    assert r["rate"] is None and r["previous_rate"] is None
    assert r["habits"] == [] and r["notes"] == []
    assert [d["rate"] for d in r["days"]] == [None] * 7


async def test_a_mixed_week(client, make_habit):
    run = await _started(client, make_habit, name="Run", days=[0, 2, 4])  # Mon Wed Fri
    water = await _started(client, make_habit, name="Water", target=4)
    gym = await _started(client, make_habit, name="Gym", target=3, period="week")
    await _log(client, run, {"2026-11-30": 1, "2026-12-04": 1, "2026-12-05": 1})
    await _log(client, water, {f"2026-12-0{d}": 4 for d in (4, 5, 6)})
    await _log(client, water, {"2026-12-01": 2})
    # Done on the Monday after: must not leak into the finished week.
    await _log(client, water, {"2026-12-07": 4})
    await _log(client, gym, {"2026-12-01": 1, "2026-12-03": 2})
    await client.put(f"/habits/{run}/notes/2026-12-04", json={"text": "hills"})
    await client.put(f"/habits/{run}/notes/2026-12-08", json={"text": "later"})

    r = await _review(client)
    h = _by_name(r)
    assert (h["Run"]["met"], h["Run"]["due"]) == (2, 3)  # Saturday isn't due
    assert h["Run"]["streak"] == 1  # missed Wed
    assert [d["due"] for d in h["Run"]["days"]] == [
        True, False, True, False, True, False, False,
    ]  # fmt: skip
    assert (h["Water"]["met"], h["Water"]["due"]) == (3, 7)
    assert h["Water"]["rate"] == 0.5  # 3.5 of 7
    assert h["Water"]["streak"] == 3
    assert (h["Gym"]["met"], h["Gym"]["due"], h["Gym"]["rate"]) == (1, 1, 1.0)
    assert h["Gym"]["streak"] == 1
    assert [n["text"] for n in r["notes"]] == ["hills"]


async def test_same_numbers_as_stats_and_rings(client, make_habit):
    a = await _started(client, make_habit, name="A", start="2026-11-18")
    b = await _started(client, make_habit, name="B", target=3, days=[1, 2, 6])
    c = await _started(client, make_habit, name="C", target=4, period="week")
    await _log(client, a, {"2026-11-24": 1, "2026-12-01": 1, "2026-12-06": 1})
    await _log(client, b, {"2026-12-01": 2, "2026-12-06": 3, "2026-11-25": 1})
    await _log(client, c, {"2026-11-26": 1, "2026-12-02": 3})
    await client.post(f"/habits/{a}/archive")

    stats = (await client.get("/stats")).json()
    for monday in ("2026-11-16", "2026-11-23", "2026-11-30"):
        r = await _review(client, monday)

        def weekly(series, monday=monday):
            return next(w["rate"] for w in series["weekly"] if w["start"] == monday)

        assert r["rate"] == weekly(stats["overall"])
        per = {h["id"]: weekly(h) for h in stats["habits"]}
        for h in r["habits"]:
            assert h["rate"] == per[h["id"]], (monday, h["name"])
        year = {d["date"]: d["rate"] for d in stats["year"]}
        assert {d["date"]: d["rate"] for d in r["days"]} == {
            d["date"]: year[d["date"]] for d in r["days"]
        }
    last, before = await _review(client), await _review(client, "2026-11-23")
    assert last["previous_rate"] == before["rate"]


async def test_sunday_miss_ends_the_streak(client, make_habit):
    hid = await _started(client, make_habit, name="Read")
    await _log(client, hid, {f"2026-12-0{d}": 1 for d in range(1, 6)})
    assert _by_name(await _review(client))["Read"]["streak"] == 0
    await _log(client, hid, {"2026-12-06": 1})
    assert _by_name(await _review(client))["Read"]["streak"] == 6


async def test_who_is_in_the_week(client, make_habit, monkeypatch):
    from app.features.habits import router as habits_router

    await _started(client, make_habit, name="New", start="2026-12-08")
    await _started(client, make_habit, name="Midweek", start="2026-12-03")
    gone = await _started(client, make_habit, name="Gone", start="2026-11-02")
    away = await _started(client, make_habit, name="Away")
    for hid, day, path, body in (
        (gone, dt.date(2026, 11, 30), "archive", None),
        (away, dt.date(2026, 11, 30), "pause", {"until": "2026-12-06"}),
    ):
        monkeypatch.setattr(habits_router, "today_in", lambda _tz, d=day: d)
        r = await client.post(f"/habits/{hid}/{path}", json=body)
        assert r.status_code == 200, r.text
    monkeypatch.setattr(habits_router, "today_in", lambda _tz: TODAY)

    r = await _review(client)
    h = _by_name(r)
    assert set(h) == {"Midweek", "Away"}  # not started yet; archived on the Monday
    assert h["Midweek"]["due"] == 4
    assert (h["Away"]["due"], h["Away"]["rate"]) == (0, None)  # off, not 0%
    assert r["earliest"] == "2026-11-02"


async def test_which_weeks_can_be_asked_for(client):
    async def code(start):
        return (await client.get("/review/week", params={"start": start})).status_code

    assert await code("2026-11-30") == 200
    assert await code("2026-12-01") == 400  # not a Monday
    assert await code("2026-12-07") == 400  # this week, not over
    assert await code("nope") == 422


async def test_needs_sign_in(anon_client):
    assert (await anon_client.get("/review/week")).status_code == 401
