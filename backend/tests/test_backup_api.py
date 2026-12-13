"""Backup: export → import round-trips everything; import only adds, skips
duplicates, and is all-or-nothing."""


async def _seed(client, make_habit):
    run = await make_habit(name="Run", days=[0, 2, 4], unit="km", target=5)
    gym = await make_habit(name="Gym", period="week", target=3, color="#22c55e")
    old = await make_habit(name="Old", icon="📦")
    for h in (run, gym, old):
        await client.patch(f"/habits/{h['id']}", json={"started_on": "2026-11-01"})
    for d, c in [("2026-11-02", 5), ("2026-11-04", 3), ("2026-12-09", 6)]:
        await client.put(f"/habits/{run['id']}/completions/{d}", json={"count": c})
    await client.put(f"/habits/{gym['id']}/completions/2026-12-08", json={"count": 2})
    await client.put(f"/habits/{old['id']}/completions/2026-11-10", json={"count": 1})
    await client.put(
        f"/habits/{run['id']}/notes/2026-11-04", json={"text": "hills, tough"}
    )
    await client.put(
        f"/habits/{run['id']}/notes/2026-11-05", json={"text": "rest, sore"}
    )
    await client.post(f"/habits/{run['id']}/pause", json={"until": "2026-12-15"})
    await client.post(f"/habits/{old['id']}/archive")
    return run, gym, old


def _strip(backup: dict) -> dict:
    b = {k: v for k, v in backup.items() if k != "exported_at"}
    b["habits"] = [{k: v for k, v in h.items() if k != "order"} for h in b["habits"]]
    return b


async def test_round_trip(client, make_habit):
    await _seed(client, make_habit)
    r = await client.get("/backup/export")
    assert r.status_code == 200
    assert "attachment" in r.headers["content-disposition"]
    before = r.json()
    assert before["format"] == "eos-backup" and before["version"] == 1
    assert [h["name"] for h in before["habits"]] == ["Run", "Gym", "Old"]

    # Wipe everything, then import the file.
    for h in (await client.get("/habits")).json() + (
        await client.get("/habits/archived")
    ).json():
        await client.delete(f"/habits/{h['id']}")
    r = await client.post("/backup/import", json=before)
    assert r.status_code == 200
    assert r.json() == {
        "imported": 3,
        "skipped": [],
        "completions": 5,
        "notes": 2,
        "moods": 0,
    }

    after = (await client.get("/backup/export")).json()
    assert _strip(after) == _strip(before)
    # Archived stays archived; streaks/schedule behave the same.
    assert [h["name"] for h in (await client.get("/habits/archived")).json()] == ["Old"]
    run = next(h for h in (await client.get("/habits")).json() if h["name"] == "Run")
    assert run["days"] == [0, 2, 4] and run["unit"] == "km"
    assert run["paused_today"] and run["paused_until"] == "2026-12-15"
    assert before["habits"][0]["pauses"] == [
        {"start": "2026-12-10", "end": "2026-12-15"}
    ]


async def test_import_twice_skips_duplicates(client, make_habit):
    await _seed(client, make_habit)
    backup = (await client.get("/backup/export")).json()
    r = await client.post("/backup/import", json=backup)
    assert r.json()["imported"] == 0
    assert sorted(r.json()["skipped"]) == ["Gym", "Old", "Run"]
    assert len((await client.get("/habits")).json()) == 2  # Run, Gym (Old archived)


async def test_import_adds_alongside_existing_data(client, make_habit):
    await make_habit(name="Mine")
    backup = {
        "format": "eos-backup",
        "version": 1,
        "habits": [
            {
                "name": "Imported",
                "icon": "⭐",
                "color": "#8b5cf6",
                "started_on": "2026-12-01",
                "completions": [{"date": "2026-12-02", "count": 1}],
            }
        ],
    }
    r = await client.post("/backup/import", json=backup)
    assert r.json()["imported"] == 1
    names = [h["name"] for h in (await client.get("/habits")).json()]
    assert names == ["Mine", "Imported"]  # appended, nothing touched


async def test_invalid_file_imports_nothing(client):
    good = {"name": "Ok", "icon": "x", "color": "#000000", "started_on": "2026-12-01"}
    bad = {**good, "name": "Bad", "completions": [{"date": "2026-12-02", "count": 0}]}
    r = await client.post(
        "/backup/import",
        json={"format": "eos-backup", "version": 1, "habits": [good, bad]},
    )
    assert r.status_code == 422
    assert (await client.get("/habits")).json() == []
    for wrong in (
        {"format": "other", "version": 1, "habits": []},
        {"format": "eos-backup", "version": 2, "habits": []},
    ):
        assert (await client.post("/backup/import", json=wrong)).status_code == 422
    dup = {
        **good,
        "completions": [
            {"date": "2026-12-02", "count": 1},
            {"date": "2026-12-02", "count": 2},
        ],
    }
    r = await client.post(
        "/backup/import", json={"format": "eos-backup", "version": 1, "habits": [dup]}
    )
    assert r.status_code == 422


async def test_csv_export(client, make_habit):
    await _seed(client, make_habit)
    r = await client.get("/backup/export.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert r.text.startswith("\ufeff")  # BOM, so Excel reads UTF-8
    lines = r.text.lstrip("\ufeff").strip().splitlines()
    assert lines[0] == "habit,date,count,target,period,unit,note,archived"
    assert 'Run,2026-11-04,3,5,day,km,"hills, tough",' in lines
    assert 'Run,2026-11-05,0,5,day,km,"rest, sore",' in lines  # note without a count
    assert "Old,2026-11-10,1,1,day,,,yes" in lines
    assert len(lines) == 1 + 6


async def test_export_empty(client):
    b = (await client.get("/backup/export")).json()
    assert b["habits"] == []
    csv = (await client.get("/backup/export.csv")).text.lstrip("\ufeff").strip()
    assert csv == "habit,date,count,target,period,unit,note,archived"


async def test_old_file_without_pauses_still_imports(client):
    backup = {
        "format": "eos-backup",
        "version": 1,
        "habits": [
            {
                "name": "Tea",
                "icon": "🍵",
                "color": "#22c55e",
                "started_on": "2026-12-01",
            }
        ],
    }
    r = await client.post("/backup/import", json=backup)
    assert r.status_code == 200 and r.json()["imported"] == 1
    tea = (await client.get("/habits")).json()[0]
    assert tea["pauses"] == [] and tea["paused_today"] is False


async def test_backwards_pause_is_refused(client):
    backup = {
        "format": "eos-backup",
        "version": 1,
        "habits": [
            {
                "name": "Tea",
                "icon": "🍵",
                "color": "#22c55e",
                "started_on": "2026-12-01",
                "pauses": [{"start": "2026-12-05", "end": "2026-12-04"}],
            }
        ],
    }
    assert (await client.post("/backup/import", json=backup)).status_code == 422
    assert (await client.get("/habits")).json() == []
