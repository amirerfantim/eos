import { describe, expect, it } from 'vitest'
import type { ReviewHabit } from '../../api/types'
import { group, hadHabits, headline, lastWeek, summary, topStreak } from './week'

const DAYS = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']
const habit = (o: Partial<ReviewHabit> & { counts?: number[]; offDays?: number[] }): ReviewHabit => ({
  id: 'x', name: 'x', icon: 'x', color: '#fff', target: 1, period: 'day', unit: null, rate: 1, met: 7, due: 7, streak: 0,
  days: DAYS.map((date, i) => ({ date, count: o.counts?.[i] ?? 0, due: !o.offDays?.includes(i) })),
  ...o,
})

describe('weekly review', () => {
  it('sorts habits into went well / needs care / off', () => {
    const g = group([
      habit({ id: 'a', rate: 0.2 }), habit({ id: 'b', rate: 0.8 }), habit({ id: 'c', rate: null }),
      habit({ id: 'd', rate: 1 }), habit({ id: 'e', rate: 0 }),
    ])
    expect(g.well.map((h) => h.id)).toEqual(['d', 'b'])
    expect(g.care.map((h) => h.id)).toEqual(['e', 'a'])
    expect(g.off.map((h) => h.id)).toEqual(['c'])
  })

  it('says what was met and missed, never a rest day', () => {
    expect(summary(habit({ counts: [1, 0, 1, 0, 1, 1, 0], offDays: [6], met: 4, due: 6 }))).toBe('4 of 6 days · missed Tue, Thu')
    expect(summary(habit({ counts: [1, 1, 1, 1, 1, 1, 1] }))).toBe('7 of 7 days')
    expect(summary(habit({ met: 0 }))).toBe('0 of 7 days')
    expect(summary(habit({ due: 0, met: 0, rate: null }))).toBe('off this week')
    expect(summary(habit({ period: 'week', target: 3, due: 1, met: 0, counts: [1, 0, 1] }))).toBe('2 of 3 times this week')
  })

  it('names the longest streak, if there is one', () => {
    expect(topStreak([habit({ id: 'd', streak: 9 }), habit({ id: 'w', streak: 2, period: 'week' })])?.id).toBe('w')
    expect(topStreak([habit({ streak: 1 })])).toBeNull()
    expect(topStreak([])).toBeNull()
  })

  it('words the rate', () => {
    expect([null, 0, 0.1, 0.5, 0.75, 1].map(headline)).toEqual([
      'A week off', 'A quiet week', 'A hard week', 'A mixed week', 'A good week', 'A bright week',
    ])
  })

  it('looks at the last finished week', () => {
    expect(lastWeek('2026-12-13')).toBe('2026-11-30') // Sunday: this week isn't over
    expect(lastWeek('2026-12-14')).toBe('2026-12-07') // Monday
    expect(hadHabits([{ created_at: '2026-12-06T00:00:00Z' }], '2026-11-30')).toBe(true)
    expect(hadHabits([{ created_at: '2026-12-07T00:00:00Z' }], '2026-11-30')).toBe(false)
  })
})
