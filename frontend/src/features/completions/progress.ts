// Goal math shared by the heatmap and the detail stats. Mirrors the backend's
// habits/stats.py: a daily goal is met when a day's count reaches the target; a
// weekly goal when an ISO week's (Mon–Sun) summed count does.

import type { DayCount, Pause } from '../../api/types'
import { addDays, isoDate, parseISO, startOfISOWeek } from '../../lib/date'

export type Period = 'day' | 'week'

/** 'YYYY-MM-DD' → count, for O(1) lookups. */
export function countMap(days: DayCount[]): Map<string, number> {
  return new Map(days.map((d) => [d.date, d.count]))
}

/** ISO week start ('YYYY-MM-DD' of its Monday) for a day. */
export function weekKey(iso: string): string {
  return isoDate(startOfISOWeek(parseISO(iso)))
}

/** Summed count per ISO week, keyed by the week's Monday. */
export function weekTotals(days: DayCount[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const d of days) {
    const k = weekKey(d.date)
    m.set(k, (m.get(k) ?? 0) + d.count)
  }
  return m
}

/** Whether `iso` falls inside one of the pauses (inclusive). */
export function isPaused(pauses: Pause[] | undefined, iso: string): boolean {
  return !!pauses?.some((p) => p.start <= iso && iso <= p.end)
}

/** Fraction of the goal, 0..1 (capped). */
export function fraction(count: number, target: number): number {
  return Math.min(1, count / Math.max(1, target))
}

/** Met periods — scheduled days (daily goal) or weeks (weekly goal) —
 *  optionally limited to those dated within `prefix` (e.g. '2026-12' for this
 *  month). A week is dated by its Thursday, the ISO rule, so it belongs to the
 *  month holding most of its days. A daily goal done on a rest day (a weekday
 *  outside `schedule`, 0 = Mon) or on a paused day isn't a met goal — same rule
 *  as the backend. */
export function metPeriods(
  days: DayCount[],
  target: number,
  period: Period,
  prefix = '',
  schedule: number[] = [0, 1, 2, 3, 4, 5, 6],
  pauses: Pause[] = [],
): number {
  const entries =
    period === 'week'
      ? [...weekTotals(days)].map(([monday, c]) => [isoDate(addDays(parseISO(monday), 3)), c] as const)
      : days
          .filter((d) => schedule.includes((parseISO(d.date).getDay() + 6) % 7) && !isPaused(pauses, d.date))
          .map((d) => [d.date, d.count] as const)
  return entries.filter(([k, c]) => c >= target && k.startsWith(prefix)).length
}
