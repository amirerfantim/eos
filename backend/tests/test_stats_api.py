"""Statistics: rates use the ring's partial credit, so they agree with the
day summary; archived and not-yet-started days follow the same rules."""

import datetime as dt

from app.features.stats import calc
from tests.conftest import TODAY

D = dt.date
YESTERDAY = TODAY - dt.timedelta(days=1)


async def _stats(client) -> dict:
    r = await client.get("/stats")
    assert r.status_code == 200, r.text
    return r.json()


def _habit(stats: dict, name: str) -> dict:
    return next(h for h in stats["habits"] if h["name"] == name)


async def _put(client, hid, day, count):
    r = await client.put(f"/habits/{hid}/completions/{day}", json={"count": count})
    assert r.status_code == 204


async def _started(make_habit, client, start="2026-12-01", **kw):
    h = await make_habit(**kw)
    await client.patch(f"/habits/{h['id']}", json={"started_on": start})
    return h


async def test_empty(client):
    s = await _stats(client)
    assert s["today"] == TODAY.isoformat()
    assert s["habits"] == []
    assert s["overall"]["rate_all"] is None
    assert all(d["rate"] is None for d in s["year"])


async def test_year_rates_match_day_summary(client, make_habit):
    a = await _started(make_habit, client, name="A")
    b = await _started(make_habit, client, name="B", target=4)
    w = await _started(make_habit, client, name="W", target=3, period="week")
    await _put(client, a["id"], "2026-12-02", 1)
    await _put(client, b["id"], "2026-12-02", 3)
    await _put(client, w["id"], "2026-12-08", 2)
    await _put(client, b["id"], TODAY, 1)
    await client.post(f"/habits/{a['id']}/archive")

    year = {d["date"]: d["rate"] for d in (await _stats(client))["year"]}
    summary = (
        await client.get("/habits/summary", params={"from": "2026-11-28", "to": TODAY})
    ).json()
    for day in summary:
        expected = round(day["progress"] / day["total"], 4) if day["total"] else None
        assert year[day["date"]] == expected, day


async def test_rates_skip_today_and_unstarted_days(client, make_habit):
    h = await _started(make_habit, client, start=YESTERDAY.isoformat())
    await _put(client, h["id"], YESTERDAY, 1)
    await _put(client, h["id"], TODAY, 0)
    s = _habit(await _stats(client), "Read")
    # Only yesterday is a completed habit-day (today is in progress).
    assert s["rate_all"] == 1.0
    assert s["rate_30d"] == 1.0


async def test_partial_credit(client, make_habit):
    h = await _started(make_habit, client, start=YESTERDAY.isoformat(), target=4)
    await _put(client, h["id"], YESTERDAY, 1)
    assert _habit(await _stats(client), "Read")["rate_all"] == 0.25


async def test_archived_counts_only_before_archive_day(client, make_habit):
    h = await _started(make_habit, client, start="2026-12-08")
    for day in ("2026-12-08", "2026-12-09"):
        await _put(client, h["id"], day, 1)
    await client.post(f"/habits/{h['id']}/archive")  # archived today
    s = _habit(await _stats(client), "Read")
    assert s["archived_at"] is not None
    assert s["rate_all"] == 1.0  # Dec 8 + Dec 9 only
    year = {d["date"]: d["rate"] for d in (await _stats(client))["year"]}
    assert year["2026-12-09"] == 1.0
    assert year[TODAY.isoformat()] is None  # no habit counts today


async def test_weekdays_daily_goals_only(client, make_habit):
    d = await _started(make_habit, client, name="Daily")
    w = await _started(make_habit, client, name="Weekly", target=2, period="week")
    await _put(client, d["id"], "2026-12-07", 1)  # Monday
    await _put(client, w["id"], "2026-12-08", 2)  # Tuesday
    s = await _stats(client)
    # Tuesdays Dec 1 + Dec 8: only the daily habit counts (0 + 0). If the weekly
    # habit's Tuesday (2/2 → credit 1) were pooled in, this would be 0.33.
    tue = s["overall"]["weekdays"][1]
    assert (tue["rate"], tue["days"]) == (0.0, 2)
    assert s["overall"]["weekdays"][0]["rate"] == 1.0  # the one Monday, Dec 7
    assert _habit(s, "Weekly")["weekdays"] is None
    assert len(_habit(s, "Daily")["weekdays"]) == 7


async def test_weekly_credit_is_week_to_date(client, make_habit):
    w = await _started(make_habit, client, start="2026-12-07", target=4, period="week")
    await _put(client, w["id"], "2026-12-08", 2)
    year = {d["date"]: d["rate"] for d in (await _stats(client))["year"]}
    assert (year["2026-12-07"], year["2026-12-08"], year["2026-12-09"]) == (
        0.0,
        0.5,
        0.5,
    )


async def test_met_week_rates_full(client, make_habit):
    # Met on Friday (3 of 3): the week's rate is 100%, not the ~71% average of
    # its rising week-to-date credit. The year view keeps day-by-day credit.
    w = await _started(make_habit, client, start="2026-11-30", target=3, period="week")
    for day in ("2026-11-30", "2026-12-02", "2026-12-04"):
        await _put(client, w["id"], day, 1)
    s = await _stats(client)
    weeks = {p["start"]: p["rate"] for p in _habit(s, "Read")["weekly"]}
    assert weeks["2026-11-30"] == 1.0
    assert weeks["2026-12-07"] == 0.0  # this week, nothing yet
    year = {d["date"]: d["rate"] for d in s["year"]}
    assert year["2026-11-30"] == 0.3333


async def test_totals_and_records(client, make_habit):
    h = await _started(make_habit, client, start="2026-11-01", target=2, unit="pages")
    for day, c in [
        ("2026-11-03", 2),
        ("2026-11-04", 3),
        ("2026-12-01", 2),
        ("2026-12-02", 1),
    ]:
        await _put(client, h["id"], day, c)
    s = _habit(await _stats(client), "Read")
    assert s["total_count"] == 8
    assert s["met"] == 3  # Nov 3, Nov 4, Dec 1
    assert s["best_streak"] == 2
    assert s["best_month"] == {"month": "2026-11-01", "met": 2}
    assert s["unit"] == "pages" and s["started_on"] == "2026-11-01"


async def test_series_shape(client, make_habit):
    await _started(make_habit, client)
    s = await _stats(client)
    weekly, monthly = s["overall"]["weekly"], s["overall"]["monthly"]
    assert len(weekly) == 26 and weekly[-1]["start"] == "2026-12-07"
    assert len(monthly) == 12 and monthly[-1]["start"] == "2026-12-01"
    assert monthly[0]["start"] == "2026-01-01"
    assert s["year"][0]["date"] == "2026-01-01"
    assert s["year"][-1]["date"] == TODAY.isoformat()


async def test_archived_habits_listed_after_active(client, make_habit):
    a = await make_habit(name="A")
    await make_habit(name="B")
    await client.post(f"/habits/{a['id']}/archive")
    assert [h["name"] for h in (await _stats(client))["habits"]] == ["B", "A"]


def test_calc_best_month_tie_prefers_latest():
    met = [D(2026, 1, 5), D(2026, 2, 5)]
    assert calc.best_month(met) == (D(2026, 2, 1), 1)


def test_calc_weekly_met_dated_by_thursday():
    h = calc.HabitData(
        start=D(2026, 11, 30),
        archived=None,
        target=3,
        period="week",
        counts={D(2026, 11, 30): 3},
    )
    assert calc.met_periods(h) == [D(2026, 12, 3)]  # Nov 30 week → December
