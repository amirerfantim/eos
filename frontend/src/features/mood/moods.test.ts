import { describe, expect, it } from 'vitest'
import type { HabitMood } from '../../api/types'
import { average, lastDays, splitInsights } from './moods'

const habit = (id: string, done: number, not_done: number) => ({ id, done, not_done }) as HabitMood

describe('mood', () => {
  it('only calls a clear gap a difference', () => {
    const s = splitInsights([habit('run', 4.5, 3), habit('read', 3.2, 3), habit('tv', 3, 3.4), habit('late', 2, 4)])
    expect(s.better.map((h) => h.id)).toEqual(['run'])
    expect(s.same.map((h) => h.id)).toEqual(['read'])
    expect(s.worse.map((h) => h.id)).toEqual(['late', 'tv'])
  })

  it('lines up the last days, gaps included', () => {
    const days = lastDays([{ date: '2026-12-11', mood: 2 }, { date: '2026-12-13', mood: 5 }, { date: '2026-11-01', mood: 1 }], '2026-12-13', 3)
    expect(days).toEqual([
      { date: '2026-12-11', mood: 2 }, { date: '2026-12-12', mood: null }, { date: '2026-12-13', mood: 5 },
    ])
    expect(average(days)).toBe(3.5)
    expect(average([{ mood: null }])).toBeNull()
  })
})
