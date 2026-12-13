import { useCallback, useState } from 'react'
import type { Habit } from '../../api/types'
import { todayISO } from '../../lib/date'
import { challengeFinished, challengeOn } from '../habits/challenge'
import { milestoneReached } from './milestones'

export interface Party {
  habit: Habit
  kind: 'streak' | 'challenge'
  /** days (or weeks) in a row, or the challenge's length in days */
  at: number
}

const KEY = 'eos-milestone-seen'

/** True the first time only: un-doing and re-doing a habit isn't news.
 *  Keeps today's entries; older ones are dropped. */
function firstTime({ habit, kind, at }: Party): boolean {
  const today = todayISO()
  const id = `${today}:${habit.id}:${kind}:${at}`
  try {
    const seen = (JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]).filter((s) => s.startsWith(today))
    if (seen.includes(id)) return false
    localStorage.setItem(KEY, JSON.stringify([...seen, id]))
  } catch {
    /* can't remember — celebrate anyway */
  }
  return true
}

/** What setting today's count achieves, if anything. Finishing a challenge is
 *  the bigger news when both happen at once. */
function achieved(habit: Habit, count: number): Party | null {
  const today = todayISO()
  if (challengeFinished(habit, count, today)) {
    return { habit, kind: 'challenge', at: challengeOn(habit, today)!.total }
  }
  const at = milestoneReached(habit, count)
  return at === null ? null : { habit, kind: 'streak', at }
}

/** Celebrate when setting *today's* count reaches a milestone or finishes a
 *  challenge. */
export function useCelebration() {
  const [party, setParty] = useState<Party | null>(null)
  const check = useCallback((habit: Habit, count: number) => {
    const next = achieved(habit, count)
    if (next && firstTime(next)) {
      navigator.vibrate?.([20, 60, 40])
      setParty(next)
    }
  }, [])
  const close = useCallback(() => setParty(null), [])
  return { party, check, close }
}
