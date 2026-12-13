// Streak milestones: which ones exist, which are earned, and when reaching one
// is worth a celebration. Everything is derived from the streaks the server
// already computes, so there is nothing to store or to get out of step.

import type { GoalPeriod, Habit } from '../../api/types'

/** A week / a month / 100 days / a year — and about the same for weekly goals. */
const STEPS: Record<GoalPeriod, readonly number[]> = {
  day: [7, 30, 100, 365],
  week: [4, 12, 26, 52],
}

type Streaks = Pick<Habit, 'period' | 'current_streak' | 'best_streak'>

export interface Badge {
  at: number
  earned: boolean
}

export function badges(h: Streaks): Badge[] {
  return STEPS[h.period].map((at) => ({ at, earned: h.best_streak >= at }))
}

/** The next milestone not earned yet, and how far the current streak is from it. */
export function nextBadge(h: Streaks): { at: number; left: number } | null {
  const at = STEPS[h.period].find((s) => s > h.best_streak)
  return at === undefined ? null : { at, left: at - h.current_streak }
}

/** The milestone reached by setting today's count, or null.
 *
 *  `h` is today's habit, from before the tap or already updated by the
 *  optimistic preview (a held stepper commits after it re-rendered). */
export function milestoneReached(h: Habit, count: number): number | null {
  if (count < h.target) return null
  // A daily goal's rest or paused day can be logged, but doesn't extend the
  // streak. (A weekly goal met during a pause does.)
  if (h.period === 'day' && (!h.scheduled_today || h.paused_today)) return null
  const streak = h.done_today ? h.current_streak : h.current_streak + 1
  return STEPS[h.period].includes(streak) ? streak : null
}

export const unitOf = (period: GoalPeriod, n: number) => `${period}${n === 1 ? '' : 's'}`
