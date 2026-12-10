"""Unit tests for the pure streak/progress logic (no database)."""

import datetime as dt

from app.features.habits.stats import compute_stats, goal_fraction

D = dt.date
THU = D(2026, 12, 10)  # ISO week Mon 12-07 … Sun 12-13


def days_back(n: int, start: dt.date = THU) -> list[dt.date]:
    return [start - dt.timedelta(days=i) for i in range(n)]


# ---- daily ---------------------------------------------------------------


def test_daily_empty():
    assert compute_stats({}, THU, 1, "day") == (False, 0, 0, 0)


def test_daily_binary_done_today():
    done, count, cur, best = compute_stats({THU: 1}, THU, 1, "day")
    assert (done, count, cur, best) == (True, 1, 1, 1)


def test_daily_streak_counts_back_from_today():
    counts = {d: 1 for d in days_back(3)}
    assert compute_stats(counts, THU, 1, "day")[2:] == (3, 3)


def test_daily_streak_not_broken_before_today_is_done():
    # Done yesterday and the day before, not yet today → streak still 2.
    counts = {d: 1 for d in days_back(2, THU - dt.timedelta(days=1))}
    done, _, cur, _ = compute_stats(counts, THU, 1, "day")
    assert (done, cur) == (False, 2)


def test_daily_gap_breaks_streak_but_best_remembers():
    counts = {d: 1 for d in days_back(4, D(2026, 12, 1))}  # 4-day run long ago
    counts |= {THU: 1}
    _, _, cur, best = compute_stats(counts, THU, 1, "day")
    assert (cur, best) == (1, 4)


def test_daily_partial_count_is_not_done():
    done, count, cur, best = compute_stats({THU: 2}, THU, 5, "day")
    assert (done, count, cur, best) == (False, 2, 0, 0)


def test_daily_overshoot_counts_as_done():
    assert compute_stats({THU: 9}, THU, 5, "day")[0] is True


# ---- weekly --------------------------------------------------------------


def test_weekly_sums_the_iso_week():
    counts = {D(2026, 12, 7): 1, D(2026, 12, 9): 2}  # Mon + Wed
    done, count, _, _ = compute_stats(counts, THU, 3, "week")
    assert (done, count) == (True, 3)


def test_weekly_ignores_previous_week():
    counts = {D(2026, 12, 6): 5}  # Sunday = previous ISO week
    done, count, _, _ = compute_stats(counts, THU, 3, "week")
    assert (done, count) == (False, 0)


def test_weekly_past_day_only_counts_week_to_date():
    # Regression: viewing Mon 12-07 must not get credit for Tue 12-08.
    counts = {D(2026, 12, 8): 3}
    done, count, _, _ = compute_stats(counts, D(2026, 12, 7), 3, "week")
    assert (done, count) == (False, 0)
    done, count, _, _ = compute_stats(counts, D(2026, 12, 8), 3, "week")
    assert (done, count) == (True, 3)


def test_weekly_streak_and_best():
    counts = {
        D(2026, 11, 23): 3,  # week of 11-23 met
        D(2026, 11, 30): 3,  # week of 11-30 met
        D(2026, 12, 8): 1,  # this week: 1/3 so far
    }
    done, count, cur, best = compute_stats(counts, THU, 3, "week")
    assert (done, count, cur, best) == (False, 1, 2, 2)


def test_weekly_best_uses_all_data_like_daily():
    # Best streak is all-time even when viewing an earlier day.
    counts = {D(2026, 12, 8): 3}
    assert compute_stats(counts, D(2026, 12, 1), 3, "week")[3] == 1


# ---- goal_fraction -------------------------------------------------------


def test_goal_fraction():
    assert goal_fraction(True, 0, 1) == 1.0
    assert goal_fraction(False, 0, 4) == 0.0
    assert goal_fraction(False, 3, 5) == 0.6
    assert goal_fraction(False, 9, 4) == 1.0  # capped
    assert goal_fraction(False, 1, 0) == 1.0  # bad target can't divide by zero
