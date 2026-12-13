// A challenge is a daily goal with a finish line ("30 days no sugar"). The
// server stores its first and last day and tallies it; this file says what it
// means on a given day.

import type { Habit } from '../../api/types'
import { addDays, isoDate, parseISO } from '../../lib/date'

/** Lengths offered when setting one up. */
export const CHALLENGE_LENGTHS = [7, 21, 30, 100] as const
export const MAX_CHALLENGE_DAYS = 366

const daysBetween = (a: string, b: string) => Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000)

/** Last day of an `n`-day challenge that starts on `start` ("7 days" = start + 6). */
export const lastDay = (start: string, n: number) => isoDate(addDays(parseISO(start), n - 1))

export type ChallengeState =
  | { state: 'running'; day: number; total: number; /** days after this one */ left: number }
  | { state: 'over'; total: number; met: number; due: number }

/** The habit's challenge as seen on `day`; null = none, or not started by then. */
export function challengeOn(h: Pick<Habit, 'challenge'>, day: string): ChallengeState | null {
  const c = h.challenge
  if (!c || day < c.start) return null
  const total = daysBetween(c.start, c.end) + 1
  if (day > c.end) return { state: 'over', total, met: c.met, due: c.due }
  return { state: 'running', day: daysBetween(c.start, day) + 1, total, left: daysBetween(day, c.end) }
}

export const leftLabel = (left: number) => (left === 0 ? 'last day' : `${left} ${left === 1 ? 'day' : 'days'} left`)

/** Setting today's count completes the challenge's last day. */
export function challengeFinished(h: Habit, count: number, today: string): boolean {
  return h.challenge?.end === today && count >= h.target && h.scheduled_today && !h.paused_today
}
