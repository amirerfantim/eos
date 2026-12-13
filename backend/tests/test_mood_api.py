"""The day's mood, and which habits go along with good days."""

import datetime as dt

from tests.conftest import TODAY

D = dt.timedelta(days=1)


def ago(n: int) -> str:
    return (TODAY - n * D).isoformat()


async def put(client, day, mood):
    return await client.put(f"/mood/{day}", json={"mood": mood})


async def test_set_change_clear(client):
    assert (await put(client, ago(0), 4)).status_code == 204
    assert (await put(client, ago(1), 2)).status_code == 204
    assert (await put(client, ago(0), 5)).status_code == 204
    assert (await client.get("/mood")).json() == [
        {"date": ago(1), "mood": 2},
        {"date": ago(0), "mood": 5},
    ]
    for _ in range(2):  # idempotent
        assert (await put(client, ago(0), None)).status_code == 204
    assert (await client.get("/mood")).json() == [{"date": ago(1), "mood": 2}]


async def test_validation(client):
    for bad in (0, 6, "x"):
        assert (await put(client, ago(0), bad)).status_code == 422
    assert (await client.put(f"/mood/{ago(0)}", json={})).status_code == 422
    assert (await put(client, ago(-1), 3)).status_code == 204  # ahead of the server
    assert (await put(client, ago(-2), 3)).status_code == 400


async def test_needs_sign_in(anon_client):
    assert (await anon_client.get("/mood")).status_code == 401
    assert (await anon_client.get("/mood/insights")).status_code == 401
    assert (await put(anon_client, ago(0), 3)).status_code == 401


async def habit(client, make_habit, done: list[int], start=30, count=1, **kw):
    h = await make_habit(**kw)
    await client.patch(f"/habits/{h['id']}", json={"started_on": ago(start)})
    for n in done:
        await client.put(
            f"/habits/{h['id']}/completions/{ago(n)}", json={"count": count}
        )
    return h["id"]


async def test_insights_wait_for_enough_days(client, make_habit):
    await habit(client, make_habit, list(range(1, 7)))
    for n in range(0, 14):  # 13 finished days + today
        await put(client, ago(n), 3)
    r = (await client.get("/mood/insights")).json()
    assert r == {"days": 13, "needed": 14, "habits": []}
    await put(client, ago(14), 3)
    r = (await client.get("/mood/insights")).json()
    assert r["days"] == 14 and len(r["habits"]) == 1


async def test_insights_compare_done_with_due_days(client, make_habit):
    for n in range(1, 21):
        await put(client, ago(n), 5 if n <= 10 else 2)
    run = await habit(client, make_habit, list(range(1, 11)), name="Run")
    tv = await habit(client, make_habit, list(range(11, 21)), name="TV")
    # Half the goal isn't done.
    half = await habit(
        client, make_habit, list(range(1, 11)), name="Half", target=2, count=1
    )
    # Started 7 days ago, done on 5 of them → only 2 days without: left out.
    await habit(client, make_habit, [1, 2, 3, 4, 5], start=7, name="New")
    r = (await client.get("/mood/insights")).json()
    assert [h["id"] for h in r["habits"]] == [run, tv]
    assert (r["habits"][0]["done"], r["habits"][0]["not_done"]) == (5, 2)
    assert (r["habits"][0]["done_days"], r["habits"][0]["not_done_days"]) == (10, 10)
    assert (r["habits"][1]["done"], r["habits"][1]["not_done"]) == (2, 5)
    assert half not in [h["id"] for h in r["habits"]]


async def test_insights_skip_rest_days_and_take_weekly_progress(client, make_habit):
    for n in range(1, 29):
        await put(client, ago(n), 4)
    # Four weeks: 20 weekdays due, 8 weekend days not.
    await habit(
        client,
        make_habit,
        [n for n in range(1, 29) if (TODAY - n * D).weekday() < 3],
        days=[0, 1, 2, 3, 4],
    )
    await habit(
        client, make_habit, list(range(1, 11)), name="Gym", period="week", target=3
    )
    by = {h["name"]: h for h in (await client.get("/mood/insights")).json()["habits"]}
    assert (by["Read"]["done_days"], by["Read"]["not_done_days"]) == (12, 8)
    assert (by["Gym"]["done_days"], by["Gym"]["not_done_days"]) == (10, 18)


async def test_backup_keeps_moods_and_never_overwrites(client, make_habit):
    await make_habit()
    await put(client, ago(0), 4)
    await put(client, ago(1), 2)
    data = (await client.get("/backup/export")).json()
    assert data["moods"] == [
        {"date": ago(1), "mood": 2},
        {"date": ago(0), "mood": 4},
    ]
    await put(client, ago(1), None)
    await put(client, ago(0), 1)
    r = (await client.post("/backup/import", json=data)).json()
    assert r["moods"] == 1
    assert (await client.get("/mood")).json() == [
        {"date": ago(1), "mood": 2},
        {"date": ago(0), "mood": 1},
    ]
    del data["moods"]  # a file from before moods existed
    assert (await client.post("/backup/import", json=data)).json()["moods"] == 0
    data["moods"] = [{"date": ago(3), "mood": 3}] * 2
    assert (await client.post("/backup/import", json=data)).status_code == 422
