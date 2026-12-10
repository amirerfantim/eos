"""API tests for habits: create / list / update / reorder / delete / summary."""

import datetime as dt

from app.features.habits import router as habits_router
from tests.conftest import TODAY


async def test_create_habit_returns_201_with_stats(make_habit):
    # Regression: creating a habit used to 500 (naive datetime into timestamptz).
    h = await make_habit(target=4)
    assert h["name"] == "Read"
    assert h["target"] == 4 and h["period"] == "day"
    assert (h["done_today"], h["count_today"], h["current_streak"]) == (False, 0, 0)


async def test_new_habit_starts_on_local_today(make_habit, monkeypatch):
    # Regression: the start day came from the UTC clock, not the user's day.
    # Pin the user's "today" to a day the real UTC clock can't be on.
    local_today = dt.date(2031, 1, 1)
    monkeypatch.setattr(habits_router, "today_in", lambda _tz: local_today)
    h = await make_habit()
    assert h["created_at"][:10] == local_today.isoformat()


async def test_create_validates_input(client):
    bad = {"name": "", "color": "red", "icon": "x"}
    assert (await client.post("/habits", json=bad)).status_code == 422
    missing_icon = {"name": "A", "color": "#000000"}
    assert (await client.post("/habits", json=missing_icon)).status_code == 422
    bad_period = {"name": "A", "color": "#000000", "icon": "x", "period": "month"}
    assert (await client.post("/habits", json=bad_period)).status_code == 422


async def test_list_orders_habits_and_appends_new_ones(client, make_habit):
    a = await make_habit(name="A")
    b = await make_habit(name="B")
    names = [h["name"] for h in (await client.get("/habits")).json()]
    assert names == ["A", "B"]
    assert b["order"] > a["order"]


async def test_reorder(client, make_habit):
    a, b, c = [await make_habit(name=n) for n in "ABC"]
    r = await client.put("/habits/reorder", json={"ids": [c["id"], a["id"], b["id"]]})
    assert r.status_code == 200
    assert [h["name"] for h in r.json()] == ["C", "A", "B"]
    assert [h["name"] for h in (await client.get("/habits")).json()] == ["C", "A", "B"]


async def test_update_fields(client, make_habit):
    h = await make_habit()
    r = await client.patch(
        f"/habits/{h['id']}", json={"name": "Read more", "target": 3, "period": "week"}
    )
    assert r.status_code == 200
    body = r.json()
    assert (body["name"], body["target"], body["period"]) == ("Read more", 3, "week")


async def test_update_unknown_habit_404(client):
    assert (await client.patch("/habits/nope", json={"name": "x"})).status_code == 404


async def test_start_date_edit(client, make_habit):
    # Regression: this path also stored a naive datetime and 500'd.
    h = await make_habit()
    r = await client.patch(f"/habits/{h['id']}", json={"started_on": "2026-12-01"})
    assert r.status_code == 200
    assert r.json()["created_at"][:10] == "2026-12-01"


async def test_start_date_cannot_be_in_future(client, make_habit):
    h = await make_habit()
    tomorrow = (TODAY + dt.timedelta(days=1)).isoformat()
    r = await client.patch(f"/habits/{h['id']}", json={"started_on": tomorrow})
    assert r.status_code == 400


async def test_moving_start_forward_drops_earlier_progress(client, make_habit):
    h = await make_habit()
    hid = h["id"]
    await client.patch(f"/habits/{hid}", json={"started_on": "2026-12-01"})
    await client.put(f"/habits/{hid}/completions/2026-12-02", json={"count": 1})
    await client.put(f"/habits/{hid}/completions/2026-12-08", json={"count": 1})
    await client.patch(f"/habits/{hid}", json={"started_on": "2026-12-05"})
    days = (await client.get(f"/habits/{hid}/completions")).json()
    assert [d["date"] for d in days] == ["2026-12-08"]


async def test_delete_cascades_completions(client, make_habit):
    h = await make_habit()
    hid = h["id"]
    await client.put(f"/habits/{hid}/completions/{TODAY}", json={"count": 1})
    assert (await client.delete(f"/habits/{hid}")).status_code == 204
    assert (await client.get("/habits")).json() == []
    assert (await client.get(f"/habits/{hid}/completions")).status_code == 404
    assert (await client.delete(f"/habits/{hid}")).status_code == 404


async def test_list_as_of_a_past_day(client, make_habit):
    h = await make_habit(target=2)
    hid = h["id"]
    await client.put(f"/habits/{hid}/completions/2026-12-08", json={"count": 2})
    today = (await client.get("/habits")).json()[0]
    past = (await client.get("/habits", params={"on": "2026-12-08"})).json()[0]
    assert (today["count_today"], today["done_today"]) == (0, False)
    assert (past["count_today"], past["done_today"]) == (2, True)


# ---- day summary (date-strip rings) --------------------------------------


async def test_summary_partial_progress(client, make_habit):
    binary = await make_habit(name="Bin")
    counted = await make_habit(name="Cnt", target=4)
    await client.put(f"/habits/{binary['id']}/completions/{TODAY}", json={"count": 1})
    await client.put(f"/habits/{counted['id']}/completions/{TODAY}", json={"count": 2})
    r = await client.get("/habits/summary", params={"from": TODAY, "to": TODAY})
    assert r.status_code == 200
    assert r.json() == [
        {"date": TODAY.isoformat(), "done": 1, "total": 2, "progress": 1.5}
    ]


async def test_summary_only_counts_started_habits(client, make_habit):
    h = await make_habit()
    await client.patch(f"/habits/{h['id']}", json={"started_on": "2026-12-09"})
    r = await client.get(
        "/habits/summary", params={"from": "2026-12-08", "to": "2026-12-09"}
    )
    assert [d["total"] for d in r.json()] == [0, 1]


async def test_summary_weekly_is_week_to_date(client, make_habit):
    h = await make_habit(target=3, period="week")
    await client.patch(f"/habits/{h['id']}", json={"started_on": "2026-12-07"})
    await client.put(f"/habits/{h['id']}/completions/2026-12-08", json={"count": 1})
    r = await client.get(
        "/habits/summary", params={"from": "2026-12-07", "to": "2026-12-08"}
    )
    # Mon has no credit yet; Tue has 1 of 3.
    assert [d["progress"] for d in r.json()] == [0.0, 0.3333]


async def test_summary_rejects_bad_ranges(client):
    r = await client.get(
        "/habits/summary", params={"from": "2026-12-10", "to": "2026-12-01"}
    )
    assert r.status_code == 400
    r = await client.get(
        "/habits/summary", params={"from": "2020-01-01", "to": "2026-12-01"}
    )
    assert r.status_code == 400
