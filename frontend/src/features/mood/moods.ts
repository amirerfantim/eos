// The five faces, and how the insights are worded and sorted (no UI).

import type { DayMood, HabitMood } from '../../api/types'
import { addDays, isoDate, parseISO } from '../../lib/date'

export const FACES = [
  { mood: 1, face: '😞', label: 'Awful' },
  { mood: 2, face: '🙁', label: 'Bad' },
  { mood: 3, face: '😐', label: 'Okay' },
  { mood: 4, face: '🙂', label: 'Good' },
  { mood: 5, face: '😄', label: 'Great' },
] as const

/** A smaller gap than this (out of 5) says nothing. */
export const CLEAR = 0.3

export function splitInsights(habits: HabitMood[]) {
  const gap = (h: HabitMood) => h.done - h.not_done
  return {
    better: habits.filter((h) => gap(h) >= CLEAR),
    worse: habits.filter((h) => gap(h) <= -CLEAR).reverse(), // biggest drop first
    same: habits.filter((h) => Math.abs(gap(h)) < CLEAR),
  }
}

/** The last `n` days through `today`, oldest first; null = no mood that day. */
export function lastDays(moods: DayMood[], today: string, n: number) {
  const by = new Map(moods.map((m) => [m.date, m.mood]))
  return Array.from({ length: n }, (_, i) => {
    const date = isoDate(addDays(parseISO(today), i - n + 1))
    return { date, mood: by.get(date) ?? null }
  })
}

export function average(days: { mood: number | null }[]): number | null {
  const set = days.flatMap((d) => (d.mood === null ? [] : [d.mood]))
  return set.length ? set.reduce((a, b) => a + b, 0) / set.length : null
}
