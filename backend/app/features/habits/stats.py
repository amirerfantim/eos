"""Streak / progress computation.

Pure functions over a habit's per-day completion counts — no DB access — so they
are trivial to unit-test and reason about.

A "period" is met when the counts within it sum to at least the target:
- period="day":  each calendar day is judged on its own count.
- period="week": each ISO week (Mon–Sun) is judged on its summed count.

Streaks are runs of consecutive *met periods* ending at the current one (or the
previous one, if the current period isn't finished yet — so a streak isn't shown
as broken before the day/week is over).

A daily goal can be scheduled on some weekdays only (`days`, a Mon=bit0 …
Sun=bit6 mask). Unscheduled days are rest days: they're skipped — they neither
extend nor break a streak, and progress logged on them doesn't count toward it.
"""

import datetime as dt

ALL_DAYS = 0b1111111  # every weekday scheduled


def is_scheduled(days: int, day: dt.date) -> bool:
    """Whether `day`'s weekday is in the `days` mask (Mon = bit 0)."""
    return bool(days >> day.weekday() & 1)


def days_to_list(days: int) -> list[int]:
    """Mask → sorted weekday numbers (0 = Monday … 6 = Sunday)."""
    return [wd for wd in range(7) if days >> wd & 1]


def list_to_days(weekdays: list[int]) -> int:
    """Weekday numbers → mask."""
    mask = 0
    for wd in weekdays:
        mask |= 1 << wd
    return mask


_BASE_MONDAY = dt.date(2000, 1, 3).toordinal()


def _sched_index(day: dt.date, days: int) -> int:
    """Position of a scheduled `day` in the sequence of all scheduled days, so
    two scheduled days are consecutive iff their indices differ by 1."""
    weeks = (day.toordinal() - _BASE_MONDAY) // 7
    within = sum(1 for wd in range(day.weekday()) if days >> wd & 1)
    return weeks * bin(days).count("1") + within


def _week_start(day: dt.date) -> dt.date:
    """Monday of the ISO week containing `day`."""
    return day - dt.timedelta(days=day.weekday())


def compute_stats(
    counts: dict[dt.date, int],
    today: dt.date,
    target: int,
    period: str,
    days: int = ALL_DAYS,
) -> tuple[bool, int, int, int]:
    """Return (done_today, count_today, current_streak, best_streak).

    - done_today:   the current period's target is met.
    - count_today:  progress within the current period (today's count for a
                    daily goal; the running week total for a weekly goal).
    - current_streak / best_streak: consecutive met periods.
    """
    if period == "week":
        return _weekly_stats(counts, today, target)
    return _daily_stats(counts, today, target, days or ALL_DAYS)


def goal_fraction(met: bool, count: int, target: int) -> float:
    """Partial credit toward a period's goal, 0..1 (3 of 5 → 0.6).

    Each step toward a counted goal moves a day's ring; capped at 1 so
    overshooting a goal can't inflate the rate.
    """
    if met:
        return 1.0
    return min(1.0, count / max(1, target))


def _daily_stats(
    counts: dict[dt.date, int], today: dt.date, target: int, days: int
) -> tuple[bool, int, int, int]:
    count_today = counts.get(today, 0)
    done_today = count_today >= target

    def met(day: dt.date) -> bool:
        return counts.get(day, 0) >= target

    # Walk back over scheduled days from today (or yesterday, if today isn't
    # met yet or is a rest day), skipping rest days.
    current = 0
    if counts:
        earliest = min(counts)
        cursor = today
        if not (is_scheduled(days, today) and done_today):
            cursor -= dt.timedelta(days=1)
        while cursor >= earliest:
            if is_scheduled(days, cursor):
                if not met(cursor):
                    break
                current += 1
            cursor -= dt.timedelta(days=1)

    # Longest run of consecutive met *scheduled* days ever.
    met_idx = sorted(
        _sched_index(d, days)
        for d, c in counts.items()
        if c >= target and is_scheduled(days, d)
    )
    best = _longest_run(met_idx, 1)

    return done_today, count_today, current, best


def _weekly_stats(
    counts: dict[dt.date, int], today: dt.date, target: int
) -> tuple[bool, int, int, int]:
    # Sum each week's counts, keyed by the week's Monday. Only days up to
    # `today` count: viewing a past day shows the week as it stood *then*, not
    # credit from later days of that same week.
    # (`all_weeks` keeps every day, for the all-time best streak — same as the
    # daily path, which also judges `best` over all data.)
    by_week: dict[dt.date, int] = {}
    all_weeks: dict[dt.date, int] = {}
    for day, c in counts.items():
        week = _week_start(day)
        all_weeks[week] = all_weeks.get(week, 0) + c
        if day <= today:
            by_week[week] = by_week.get(week, 0) + c

    this_week = _week_start(today)
    count_today = by_week.get(this_week, 0)
    done_today = count_today >= target

    def met(week: dt.date) -> bool:
        return by_week.get(week, 0) >= target

    current = 0
    cursor = this_week if done_today else this_week - dt.timedelta(weeks=1)
    while met(cursor):
        current += 1
        cursor -= dt.timedelta(weeks=1)

    met_weeks = sorted(w for w, total in all_weeks.items() if total >= target)
    best = _longest_run([_week_no(w) for w in met_weeks], 1)

    return done_today, count_today, current, best


def _week_no(monday: dt.date) -> int:
    return (monday.toordinal() - _BASE_MONDAY) // 7


def _longest_run(ordered: list[int], step: int) -> int:
    """Longest run of consecutive values (spaced by `step`) in a sorted list."""
    if not ordered:
        return 0
    run = best = 1
    for prev, cur in zip(ordered, ordered[1:], strict=False):
        run = run + 1 if cur - prev == step else 1
        best = max(best, run)
    return best
