// "Skip today": one sick or busy day off. It's stored as a one-day pause, so
// streaks, rates, the heatmap and backups already treat it right; this file
// only names it and decides when it's offered.

import type { Habit } from '../../api/types'
import { dateOnly } from '../../lib/date'

/** `day` is off by itself (a one-day pause), not part of a longer pause. */
export function isSkipped(h: Pick<Habit, 'pauses'>, day: string): boolean {
  return h.pauses.some((p) => p.start === day && p.end === day)
}

/** Whether skipping today makes sense, for a habit as listed for today.
 *  Not for a weekly goal (any other day will do, and a pause would excuse the
 *  whole week), nor when the day is done, already off, or before the start. */
export function canSkip(h: Habit, today: string): boolean {
  return (
    h.period === 'day' &&
    h.scheduled_today &&
    !h.paused_today &&
    !h.done_today &&
    !h.archived_at &&
    dateOnly(h.created_at) <= today
  )
}
