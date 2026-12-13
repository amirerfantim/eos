"""Which habits go along with good days — pure functions, no database.

For each habit, the average mood on days it was done is compared with the days
it was due but not done. "Due" is the statistics' rule (calc.day_credits): from
the start day, no rest, paused or archived days. It shows what goes together,
not what causes what.
"""

import datetime as dt
from dataclasses import dataclass

from app.features.stats.calc import HabitData, day_credits

# Below these, an average is mostly chance.
MIN_DAYS = 14  # days with a mood, overall
MIN_SIDE = 5  # ... and on each side of a comparison


@dataclass
class Comparison:
    done: float  # average mood on days it was done
    not_done: float
    done_days: int
    not_done_days: int

    @property
    def difference(self) -> float:
        return self.done - self.not_done


def compare(
    h: HabitData, moods: dict[dt.date, int], until: dt.date
) -> Comparison | None:
    """None when there are too few days on either side."""
    done: list[int] = []
    missed: list[int] = []
    # A weekly goal isn't judged per day: any progress counts as "done".
    needed = 1 if h.period == "week" else h.target
    for day in day_credits(h, until):
        if day in moods:
            side = done if h.counts.get(day, 0) >= needed else missed
            side.append(moods[day])
    if len(done) < MIN_SIDE or len(missed) < MIN_SIDE:
        return None
    return Comparison(
        done=round(sum(done) / len(done), 2),
        not_done=round(sum(missed) / len(missed), 2),
        done_days=len(done),
        not_done_days=len(missed),
    )
