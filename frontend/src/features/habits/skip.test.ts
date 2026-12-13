import { describe, expect, it } from 'vitest'
import type { Habit } from '../../api/types'
import { canSkip, isSkipped } from './skip'

const T = '2026-12-13'
const base = {
  period: 'day',
  scheduled_today: true,
  paused_today: false,
  done_today: false,
  archived_at: null,
  created_at: '2026-12-01T00:00:00Z',
  pauses: [],
} as unknown as Habit

describe('skip today', () => {
  it('is a one-day pause, not a day of a longer one', () => {
    expect(isSkipped({ pauses: [{ start: T, end: T }] }, T)).toBe(true)
    expect(isSkipped({ pauses: [{ start: '2026-12-12', end: T }] }, T)).toBe(false)
    expect(isSkipped({ pauses: [{ start: '2026-12-12', end: '2026-12-12' }] }, T)).toBe(false)
    expect(isSkipped({ pauses: [] }, T)).toBe(false)
  })

  it('is offered only when the day still counts and is open', () => {
    expect(canSkip(base, T)).toBe(true)
    expect(canSkip({ ...base, created_at: `${T}T00:00:00Z` }, T)).toBe(true)
    for (const off of [
      { period: 'week' as const },
      { scheduled_today: false },
      { paused_today: true }, // would cut a longer pause short
      { done_today: true },
      { archived_at: `${T}T00:00:00Z` },
      { created_at: '2026-12-14T00:00:00Z' },
    ])
      expect(canSkip({ ...base, ...off } as Habit, T)).toBe(false)
  })
})
