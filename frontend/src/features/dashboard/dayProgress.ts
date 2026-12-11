// The Today ring's numbers for one day, from that day's habit list (the list
// for a past day already holds only habits that existed then, incl. ones
// archived later). Mirrors the backend's day summary, so the ring and the
// date-strip ring for the same day always agree.

import type { Habit } from '../../api/types'
import { dateOnly } from '../../lib/date'

export interface DayProgress {
  /** habits that count toward the day (started by then) */
  counted: Habit[]
  /** how many met their goal */
  done: number
  /** 0..1 — summed partial credit / counted habits */
  progress: number
}

export function dayProgress(habits: Habit[], day: string): DayProgress {
  // A habit shows before its start day (so it can be backfilled) but only
  // counts once started — and not on its rest days (unscheduled weekdays) or
  // paused days.
  const counted = habits.filter(
    (h) => dateOnly(h.created_at) <= day && h.scheduled_today !== false && !h.paused_today,
  )
  const done = counted.filter((h) => h.done_today).length
  // Partial credit: each step toward a counted goal moves the ring (3 of 5 →
  // 0.6 of that habit), capped at 1 so overshooting can't inflate it.
  const credit = counted.reduce(
    (sum, h) => sum + (h.done_today ? 1 : Math.min(1, h.count_today / Math.max(1, h.target))),
    0,
  )
  return { counted, done, progress: counted.length ? credit / counted.length : 0 }
}
