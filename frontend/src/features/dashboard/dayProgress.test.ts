import { describe, expect, it } from 'vitest'
import type { Habit } from '../../api/types'
import { dayProgress } from './dayProgress'

const habit = (over: Partial<Habit>): Habit => ({
  id: Math.random().toString(36),
  name: 'h',
  color: '#000000',
  icon: 'x',
  order: 0,
  created_at: '2026-12-01T00:00:00Z',
  archived_at: null,
  target: 1,
  period: 'day',
  unit: null,
  days: [0, 1, 2, 3, 4, 5, 6],
  scheduled_today: true,
  paused_today: false,
  paused_until: null,
  pauses: [],
  done_today: false,
  count_today: 0,
  current_streak: 0,
  best_streak: 0,
  ...over,
})

describe('dayProgress (Today ring)', () => {
  it('leaves paused habits out, like rest days', () => {
    const r = dayProgress(
      [habit({ done_today: true, count_today: 1 }), habit({ paused_today: true }), habit({ scheduled_today: false })],
      '2026-12-10',
    )
    expect(r.counted).toHaveLength(1)
    expect(r.progress).toBe(1)
  })

  it('gives partial credit, capped at 1', () => {
    const r = dayProgress(
      [
        habit({ done_today: true, count_today: 1 }),
        habit({ target: 4, count_today: 2 }),
        habit({ target: 4, count_today: 9, done_today: true }),
        habit({}),
      ],
      '2026-12-10',
    )
    expect(r.done).toBe(2)
    expect(r.counted).toHaveLength(4)
    expect(r.progress).toBeCloseTo((1 + 0.5 + 1 + 0) / 4)
  })

  it('leaves out habits not started yet on that day', () => {
    const r = dayProgress([habit({ created_at: '2026-12-11T00:00:00Z', done_today: true }), habit({})], '2026-12-10')
    expect(r.counted).toHaveLength(1)
    expect(r.progress).toBe(0)
  })

  it('leaves out habits on their rest day', () => {
    const r = dayProgress([habit({ scheduled_today: false, done_today: true }), habit({ done_today: true })], '2026-12-10')
    expect(r.counted).toHaveLength(1)
    expect(r.done).toBe(1)
    expect(r.progress).toBe(1)
  })

  it('is zero with nothing to count', () => {
    expect(dayProgress([], '2026-12-10')).toEqual({ counted: [], done: 0, progress: 0 })
  })
})
