"""Weekday schedules: rest days don't count toward day rates, streaks or
statistics, and the API reports whether a day is scheduled."""

from tests.conftest import TODAY  # Thursday 2026-12-10

MWF = [0, 2, 4]


async def test_default_is_every_day(make_habit):
    h = await make_habit()
    assert h["days"] == [0, 1, 2, 3, 4, 5, 6]
    assert h["scheduled_today"] is True


async def test_create_with_days(make_habit):
    h = await make_habit(days=[4, 0, 2, 2])  # unsorted + duplicate
    assert h["days"] == MWF
    assert h["scheduled_today"] is False  # Thursday is a rest day


async def test_days_validation(client):
    base = {"name": "A", "color": "#000000", "icon": "x"}
    for bad in ([], [7], [-1]):
        r = await client.post("/habits", json={**base, "days": bad})
        assert r.status_code == 422, bad


async def test_update_days_and_weekly_resets_to_every_day(client, make_habit):
    h = await make_habit()
    r = await client.patch(f"/habits/{h['id']}", json={"days": MWF})
    assert r.json()["days"] == MWF
    r = await client.patch(f"/habits/{h['id']}", json={"period": "week", "target": 3})
    assert r.json()["days"] == [0, 1, 2, 3, 4, 5, 6]
    w = await make_habit(name="W", period="week", target=2, days=MWF)
    assert w["days"] == [0, 1, 2, 3, 4, 5, 6] and w["scheduled_today"] is True


async def test_rest_day_left_out_of_day_summary(client, make_habit):
    rest = await make_habit(name="Rest", days=MWF)
    await make_habit(name="Daily")
    for h in (rest,):
        await client.patch(f"/habits/{h['id']}", json={"started_on": "2026-12-01"})
    r = await client.get(
        "/habits/summary", params={"from": "2026-12-09", "to": TODAY.isoformat()}
    )
    wed, thu = r.json()
    assert wed["total"] == 1  # Wed: "Rest" scheduled; "Daily" starts today
    assert thu["total"] == 1  # Thu: only "Daily" (Rest has a rest day)


async def test_list_flags_rest_day_per_reference_day(client, make_habit):
    h = await make_habit(days=MWF)
    await client.patch(f"/habits/{h['id']}", json={"started_on": "2026-12-01"})
    on_wed = (await client.get("/habits", params={"on": "2026-12-09"})).json()[0]
    on_thu = (await client.get("/habits")).json()[0]
    assert (on_wed["scheduled_today"], on_thu["scheduled_today"]) == (True, False)


async def test_streak_skips_rest_days_via_api(client, make_habit):
    h = await make_habit(days=MWF)
    hid = h["id"]
    await client.patch(f"/habits/{hid}", json={"started_on": "2026-12-01"})
    for d in ("2026-12-04", "2026-12-07", "2026-12-09"):  # Fri, Mon, Wed
        await client.put(f"/habits/{hid}/completions/{d}", json={"count": 1})
    got = (await client.get("/habits")).json()[0]
    assert (got["current_streak"], got["best_streak"]) == (3, 3)


async def test_stats_skip_rest_days(client, make_habit):
    h = await make_habit(days=MWF)
    hid = h["id"]
    await client.patch(f"/habits/{hid}", json={"started_on": "2026-12-07"})
    for d in ("2026-12-07", "2026-12-09", "2026-12-08"):  # Mon, Wed + Tue (rest)
        await client.put(f"/habits/{hid}/completions/{d}", json={"count": 1})
    s = (await client.get("/stats")).json()
    hs = s["habits"][0]
    # Habit-days through yesterday: Mon + Wed only (Tue rest) → 100%.
    assert hs["rate_all"] == 1.0
    assert hs["met"] == 2  # the rest-day Tuesday isn't a met goal
    assert hs["total_count"] == 3  # but its count is still logged
    year = {d["date"]: d["rate"] for d in s["year"]}
    assert year["2026-12-08"] is None  # no habit-days on its rest day
    wd = {w["weekday"]: w for w in hs["weekdays"]}
    assert wd[1]["days"] == 0 and wd[1]["rate"] is None  # Tuesday never counted
