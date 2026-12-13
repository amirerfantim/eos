"""Day notes: one per habit per day, independent of the day's count."""

from tests.conftest import TODAY


async def test_set_list_update_and_clear(client, make_habit):
    h = await make_habit()
    url = f"/habits/{h['id']}/notes"
    r = await client.put(f"{url}/2026-12-08", json={"text": "  5 km, easy  "})
    assert r.status_code == 200 and r.json() == {
        "date": "2026-12-08",
        "text": "5 km, easy",
    }
    await client.put(f"{url}/2026-12-09", json={"text": "rainy"})
    assert [n["date"] for n in (await client.get(url)).json()] == [
        "2026-12-09",
        "2026-12-08",
    ]

    r = await client.put(f"{url}/2026-12-08", json={"text": "10 km"})  # update
    assert r.json()["text"] == "10 km"
    notes = (await client.get(url)).json()
    assert len(notes) == 2 and notes[1]["text"] == "10 km"

    r = await client.put(f"{url}/2026-12-08", json={"text": "   "})  # clear
    assert r.status_code == 204
    assert [n["date"] for n in (await client.get(url)).json()] == ["2026-12-09"]


async def test_note_is_independent_of_the_count(client, make_habit):
    h = await make_habit()
    hid = h["id"]
    await client.put(f"/habits/{hid}/completions/{TODAY}", json={"count": 1})
    await client.put(f"/habits/{hid}/notes/{TODAY}", json={"text": "felt good"})
    await client.put(f"/habits/{hid}/completions/{TODAY}", json={"count": 0})
    assert (await client.get(f"/habits/{hid}/notes")).json() == [
        {"date": TODAY.isoformat(), "text": "felt good"}
    ]


async def test_range_filter(client, make_habit):
    h = await make_habit()
    url = f"/habits/{h['id']}/notes"
    for d in ("2026-12-01", "2026-12-05", "2026-12-09"):
        await client.put(f"{url}/{d}", json={"text": d})
    r = await client.get(url, params={"from": "2026-12-02", "to": "2026-12-09"})
    assert [n["date"] for n in r.json()] == ["2026-12-09", "2026-12-05"]


async def test_validation_and_404(client, make_habit):
    h = await make_habit()
    url = f"/habits/{h['id']}/notes"
    assert (
        await client.put(f"{url}/{TODAY}", json={"text": "x" * 4001})
    ).status_code == 422
    assert (
        await client.put(f"{url}/{TODAY}", json={"text": "x" * 4000})
    ).status_code == 200
    assert (await client.put(f"{url}/not-a-day", json={"text": "x"})).status_code == 422
    assert (
        await client.put("/habits/nope/notes/2026-12-01", json={"text": "x"})
    ).status_code == 404
    assert (await client.get("/habits/nope/notes")).status_code == 404


async def test_notes_are_per_habit_and_deleted_with_it(client, make_habit):
    a, b = await make_habit(name="A"), await make_habit(name="B")
    await client.put(f"/habits/{a['id']}/notes/{TODAY}", json={"text": "a"})
    await client.put(f"/habits/{b['id']}/notes/{TODAY}", json={"text": "b"})
    assert (await client.get(f"/habits/{b['id']}/notes")).json()[0]["text"] == "b"
    await client.delete(f"/habits/{a['id']}")
    assert (await client.get(f"/habits/{a['id']}/notes")).status_code == 404
    assert len((await client.get(f"/habits/{b['id']}/notes")).json()) == 1


async def test_a_note_the_writer_never_saw_is_kept(client, make_habit):
    h = await make_habit()
    url = f"/habits/{h['id']}/notes/{TODAY}"

    async def put(text, replaces):
        r = await client.put(url, json={"text": text, "replaces": replaces})
        return r.json()["text"] if r.status_code == 200 else r.status_code

    assert await put("5 km", "") == "5 km"
    # Seen → replaced; sent twice → no change.
    assert await put("6 km", "5 km") == "6 km"
    assert await put("6 km", "5 km") == "6 km"
    # Written offline without seeing "6 km" → both, once, however often sent.
    assert await put("rainy", "") == "6 km\n\nrainy"
    assert await put("rainy", "") == "6 km\n\nrainy"
    # Edited again before syncing: only the writer's own part changes.
    assert await put("rainy, cold", "rainy") == "6 km\n\nrainy, cold"
    assert await put("rainy, cold", "rainy") == "6 km\n\nrainy, cold"
    # ...and deleting it leaves the unseen part.
    assert await put("", "rainy, cold") == "6 km"
    assert await put("", "rainy, cold") == "6 km"
    # Once seen, the whole note can be edited or deleted.
    assert await put("", "6 km") == 204
    assert await put("", "6 km") == 204


async def test_merging_never_drops_text_for_length(client, make_habit):
    h = await make_habit()
    url = f"/habits/{h['id']}/notes/{TODAY}"
    await client.put(url, json={"text": "a" * 500})
    r = await client.put(url, json={"text": "b" * 500, "replaces": ""})
    assert r.json()["text"] == "a" * 500 + "\n\n" + "b" * 500
    # A long note can still be edited, and survives a backup round trip.
    r = await client.put(
        url, json={"text": r.json()["text"] + "!", "replaces": r.json()["text"]}
    )
    assert r.status_code == 200 and len(r.json()["text"]) == 1003
    backup = (await client.get("/backup/export")).json()
    await client.delete(f"/habits/{h['id']}")
    r = await client.post("/backup/import", json=backup)
    assert r.status_code == 200 and r.json()["notes"] == 1
