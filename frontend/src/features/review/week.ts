// The weekly review's wording and sorting (no UI), so it can be tested.

import type { Habit, ReviewHabit } from '../../api/types'
import { addDays, dateOnly, isoDate, parseISO, startOfISOWeek } from '../../lib/date'

/** A habit at or above this did well; below it, it needs some care. */
export const GOOD = 0.8

export function group(habits: ReviewHabit[]) {
  const byRate = [...habits].sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0))
  return {
    well: byRate.filter((h) => h.rate != null && h.rate >= GOOD),
    care: byRate.filter((h) => h.rate != null && h.rate < GOOD).reverse(), // weakest first
    off: habits.filter((h) => h.rate == null),
  }
}

/** The streak worth naming: the most days in a row (a week counts as 7). */
export function topStreak(habits: ReviewHabit[]): ReviewHabit | null {
  const days = (h: ReviewHabit) => h.streak * (h.period === 'week' ? 7 : 1)
  const best = habits.reduce<ReviewHabit | null>((a, h) => (a && days(a) >= days(h) ? a : h), null)
  return best && best.streak > 1 ? best : null
}

export function headline(rate: number | null): string {
  if (rate == null) return 'A week off'
  if (rate >= 0.9) return 'A bright week'
  if (rate >= 0.7) return 'A good week'
  if (rate >= 0.4) return 'A mixed week'
  return rate > 0 ? 'A hard week' : 'A quiet week'
}

const weekday = (iso: string) => parseISO(iso).toLocaleDateString(undefined, { weekday: 'short' })

/** "5 of 7 days · missed Tue, Thu" */
export function summary(h: ReviewHabit): string {
  const total = h.days.reduce((n, d) => n + d.count, 0)
  if (h.due === 0) return 'off this week'
  if (h.period === 'week') return `${total} of ${h.target}${h.unit ? ` ${h.unit}` : ' times'} this week`
  const days = `${h.met} of ${h.due} ${h.due === 1 ? 'day' : 'days'}`
  const open = h.days.filter((d) => d.due && d.count < h.target)
  if (open.length === 0 || h.met === 0) return days
  return `${days} · missed ${open.map((d) => weekday(d.date)).join(', ')}`
}

/** Monday of the last finished week. */
export function lastWeek(today: string): string {
  return isoDate(addDays(startOfISOWeek(parseISO(today)), -7))
}

/** Something to look back on: a habit already ran during that week. */
export function hadHabits(habits: Pick<Habit, 'created_at'>[], monday: string): boolean {
  const sunday = isoDate(addDays(parseISO(monday), 6))
  return habits.some((h) => dateOnly(h.created_at) <= sunday)
}
