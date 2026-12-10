"""API tests for archiving: hidden from its archive day on, history kept."""

import datetime as dt

from tests.conftest import TODAY

YESTERDAY = TODAY - dt.timedelta(days=1)


async def _archive(client, hid):
    r = await client.post(f"/habits/{hid}/archive")
    assert r.status_code == 200, r.text
    return r.json()


async def test_archive_hides_from_today_and_lists_in_archived(client, make_habit):
    a = await make_habit(name="A")
    await make_habit(name="B")
    body = await _archive(client, a["id"])
    assert body["archived_at"][:10] == TODAY.isoformat()
    assert [h["name"] for h in (await client.get("/habits")).json()] == ["B"]
    archived = (await client.get("/habits/archived")).json()
    assert [h["name"] for h in archived] == ["A"]


async def test_archived_habit_still_shows_on_earlier_days(client, make_habit):
    h = await make_habit()
    await client.patch(f"/habits/{h['id']}", json={"started_on": "2026-12-01"})
    await client.put(f"/habits/{h['id']}/completions/{YESTERDAY}", json={"count": 1})
    await _archive(client, h["id"])
    past = (await client.get("/habits", params={"on": YESTERDAY})).json()
    assert [(x["name"], x["done_today"]) for x in past] == [("Read", True)]
    assert past[0]["archived_at"] is not None


async def test_archive_keeps_history_in_past_rates(client, make_habit):
    keep = await make_habit(name="Keep")
    gone = await make_habit(name="Gone")
    for h in (keep, gone):
        await client.patch(f"/habits/{h['id']}", json={"started_on": "2026-12-01"})
    await client.put(f"/habits/{gone['id']}/completions/{YESTERDAY}", json={"count": 1})
    params = {"from": YESTERDAY, "to": TODAY}
    before = (await client.get("/habits/summary", params=params)).json()
    await _archive(client, gone["id"])
    after = (await client.get("/habits/summary", params=params)).json()
    # Yesterday is untouched; from today the archived habit no longer counts.
    assert (
        after[0]
        == before[0]
        == {
            "date": YESTERDAY.isoformat(),
            "done": 1,
            "total": 2,
            "progress": 1.0,
        }
    )
    assert after[1]["total"] == 1


async def test_completions_survive_archive_and_restore(client, make_habit):
    h = await make_habit()
    url = f"/habits/{h['id']}/completions"
    await client.put(f"{url}/{TODAY}", json={"count": 1})
    await _archive(client, h["id"])
    assert len((await client.get(url)).json()) == 1
    r = await client.post(f"/habits/{h['id']}/restore")
    assert r.status_code == 200 and r.json()["archived_at"] is None
    assert len((await client.get(url)).json()) == 1
    today = (await client.get("/habits")).json()
    assert [(x["name"], x["done_today"]) for x in today] == [("Read", True)]
    assert (await client.get("/habits/archived")).json() == []


async def test_restore_goes_to_end_of_list(client, make_habit):
    a, b, c = [await make_habit(name=n) for n in "ABC"]
    await _archive(client, a["id"])
    await client.post(f"/habits/{a['id']}/restore")
    assert [h["name"] for h in (await client.get("/habits")).json()] == ["B", "C", "A"]


async def test_archive_is_idempotent_and_keeps_first_day(
    client, make_habit, monkeypatch
):
    from app.features.habits import router as habits_router

    h = await make_habit()
    first = await _archive(client, h["id"])
    monkeypatch.setattr(
        habits_router, "today_in", lambda _tz: TODAY + dt.timedelta(days=3)
    )
    again = await _archive(client, h["id"])
    assert again["archived_at"] == first["archived_at"]


async def test_restore_active_habit_is_noop(client, make_habit):
    h = await make_habit(name="A")
    await make_habit(name="B")
    r = await client.post(f"/habits/{h['id']}/restore")
    assert r.status_code == 200
    assert [x["name"] for x in (await client.get("/habits")).json()] == ["A", "B"]


async def test_delete_forever_from_archive(client, make_habit):
    h = await make_habit()
    await client.put(f"/habits/{h['id']}/completions/{TODAY}", json={"count": 1})
    await _archive(client, h["id"])
    assert (await client.delete(f"/habits/{h['id']}")).status_code == 204
    assert (await client.get("/habits/archived")).json() == []
    assert (await client.get(f"/habits/{h['id']}/completions")).status_code == 404


async def test_archive_unknown_habit_404(client):
    assert (await client.post("/habits/nope/archive")).status_code == 404
    assert (await client.post("/habits/nope/restore")).status_code == 404


async def test_reorder_reply_excludes_archived(client, make_habit):
    a, b = await make_habit(name="A"), await make_habit(name="B")
    await _archive(client, a["id"])
    r = await client.put("/habits/reorder", json={"ids": [b["id"]]})
    assert [h["name"] for h in r.json()] == ["B"]
