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


# ---- weekday schedules (daily goals) -------------------------------------

MON_WED_FRI = 0b0010101  # Mon=bit0, Wed=bit2, Fri=bit4


def test_schedule_helpers():
    from app.features.habits.stats import days_to_list, is_scheduled, list_to_days

    assert list_to_days([0, 2, 4]) == MON_WED_FRI
    assert days_to_list(MON_WED_FRI) == [0, 2, 4]
    assert is_scheduled(MON_WED_FRI, D(2026, 12, 7))  # Monday
    assert not is_scheduled(MON_WED_FRI, D(2026, 12, 8))  # Tuesday


def test_rest_days_neither_break_nor_extend_a_streak():
    # Mon 7, Wed 9 met; Tue 8 is a rest day; today Thu 10 is a rest day.
    counts = {D(2026, 12, 7): 1, D(2026, 12, 9): 1}
    _, _, cur, best = compute_stats(counts, THU, 1, "day", MON_WED_FRI)
    assert (cur, best) == (2, 2)
    # Every-day schedule: the gap on Tue breaks the run (only Wed counts now).
    _, _, cur, best = compute_stats(counts, THU, 1, "day")
    assert (cur, best) == (1, 1)


def test_missed_scheduled_day_breaks_the_streak():
    # Fri Dec 4 met, Mon Dec 7 missed, Wed Dec 9 met.
    counts = {D(2026, 12, 4): 1, D(2026, 12, 9): 1}
    _, _, cur, best = compute_stats(counts, THU, 1, "day", MON_WED_FRI)
    assert (cur, best) == (1, 1)


def test_rest_day_done_anyway_does_not_count():
    counts = {D(2026, 12, 8): 1, D(2026, 12, 10): 1}  # Tue + Thu: rest days
    done, count, cur, best = compute_stats(counts, THU, 1, "day", MON_WED_FRI)
    assert (done, count, cur, best) == (True, 1, 0, 0)


def test_today_unmet_scheduled_day_keeps_yesterdays_streak():
    wed = D(2026, 12, 9)
    counts = {D(2026, 12, 4): 1, D(2026, 12, 7): 1}  # Fri, Mon
    _, _, cur, _ = compute_stats(counts, wed, 1, "day", MON_WED_FRI)
    assert cur == 2  # Wed not over yet


def test_best_streak_across_weeks_with_schedule():
    # Mon/Wed/Fri for two full weeks, all met → 6 in a row.
    days = [
        D(2026, 11, 23),
        D(2026, 11, 25),
        D(2026, 11, 27),
        D(2026, 11, 30),
        D(2026, 12, 2),
        D(2026, 12, 4),
    ]
    counts = {d: 1 for d in days}
    _, _, cur, best = compute_stats(counts, THU, 1, "day", MON_WED_FRI)
    assert best == 6
    assert cur == 0  # Mon Dec 7 and Wed Dec 9 were missed


def test_weekly_goal_ignores_schedule():
    counts = {D(2026, 12, 8): 3}
    assert compute_stats(counts, THU, 3, "week", MON_WED_FRI)[0] is True
