"""API tests for completions (per-day counts that power cards and heatmap)."""

from tests.conftest import TODAY


async def test_set_and_list_counts(client, make_habit):
    h = await make_habit(target=5)
    hid = h["id"]
    url = f"/habits/{hid}/completions"
    assert (await client.put(f"{url}/{TODAY}", json={"count": 3})).status_code == 204
    assert (await client.get(url)).json() == [{"date": TODAY.isoformat(), "count": 3}]
    habit = (await client.get("/habits")).json()[0]
    assert (habit["count_today"], habit["done_today"]) == (3, False)


async def test_set_is_absolute_and_idempotent(client, make_habit):
    h = await make_habit(target=5)
    url = f"/habits/{h['id']}/completions/{TODAY}"
    for _ in range(3):
        await client.put(url, json={"count": 2})
    days = (await client.get(f"/habits/{h['id']}/completions")).json()
    assert days == [{"date": TODAY.isoformat(), "count": 2}]


async def test_zero_clears_the_day(client, make_habit):
    h = await make_habit()
    url = f"/habits/{h['id']}/completions"
    await client.put(f"{url}/{TODAY}", json={"count": 1})
    await client.put(f"{url}/{TODAY}", json={"count": 0})
    assert (await client.get(url)).json() == []


async def test_range_filter(client, make_habit):
    h = await make_habit()
    url = f"/habits/{h['id']}/completions"
    await client.patch(f"/habits/{h['id']}", json={"started_on": "2026-12-01"})
    for day in ("2026-12-01", "2026-12-05", "2026-12-09"):
        await client.put(f"{url}/{day}", json={"count": 1})
    r = await client.get(url, params={"from": "2026-12-02", "to": "2026-12-09"})
    assert [d["date"] for d in r.json()] == ["2026-12-05", "2026-12-09"]


async def test_backfill_before_start_moves_start_date(client, make_habit):
    # Regression: this path also stored a naive datetime and 500'd.
    h = await make_habit()
    r = await client.put(f"/habits/{h['id']}/completions/2026-11-20", json={"count": 1})
    assert r.status_code == 204
    habit = (await client.get("/habits")).json()[0]
    assert habit["created_at"][:10] == "2026-11-20"


async def test_clearing_before_start_does_not_move_start(client, make_habit):
    h = await make_habit()
    await client.put(f"/habits/{h['id']}/completions/2026-11-20", json={"count": 0})
    habit = (await client.get("/habits")).json()[0]
    assert habit["created_at"][:10] == TODAY.isoformat()


async def test_validation_and_404(client, make_habit):
    h = await make_habit()
    url = f"/habits/{h['id']}/completions"
    assert (await client.put(f"{url}/{TODAY}", json={"count": -1})).status_code == 422
    assert (await client.put(f"{url}/{TODAY}", json={"count": 1000})).status_code == 422
    assert (await client.put(f"{url}/not-a-date", json={"count": 1})).status_code == 422
    assert (
        await client.put(f"/habits/nope/completions/{TODAY}", json={"count": 1})
    ).status_code == 404
    assert (await client.get("/habits/nope/completions")).status_code == 404
