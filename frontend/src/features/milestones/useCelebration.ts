import { useCallback, useState } from 'react'
import type { Habit } from '../../api/types'
import { todayISO } from '../../lib/date'
import { milestoneReached } from './milestones'

export interface Party {
  habit: Habit
  at: number
}

const KEY = 'eos-milestone-seen'

/** True the first time only: un-doing and re-doing a habit isn't news.
 *  Keeps today's entries; older ones are dropped. */
function firstTime(habitId: string, at: number): boolean {
  const today = todayISO()
  const id = `${today}:${habitId}:${at}`
  try {
    const seen = (JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]).filter((s) => s.startsWith(today))
    if (seen.includes(id)) return false
    localStorage.setItem(KEY, JSON.stringify([...seen, id]))
  } catch {
    /* can't remember — celebrate anyway */
  }
  return true
}

/** Celebrate when setting *today's* count reaches a streak milestone. */
export function useCelebration() {
  const [party, setParty] = useState<Party | null>(null)
  const check = useCallback((habit: Habit, count: number) => {
    const at = milestoneReached(habit, count)
    if (at !== null && firstTime(habit.id, at)) {
      navigator.vibrate?.([20, 60, 40])
      setParty({ habit, at })
    }
  }, [])
  const close = useCallback(() => setParty(null), [])
  return { party, check, close }
}
