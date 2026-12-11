import { describe, expect, it } from 'vitest'
import { countMap, fraction, isPaused, metPeriods, weekKey, weekTotals } from './progress'

const days = (pairs: [string, number][]) => pairs.map(([date, count]) => ({ date, count }))

describe('goal progress', () => {
  it('caps the fraction at 1 and survives a bad target', () => {
    expect(fraction(3, 5)).toBe(0.6)
    expect(fraction(9, 5)).toBe(1)
    expect(fraction(0, 5)).toBe(0)
    expect(fraction(1, 0)).toBe(1)
  })

  it('maps days to counts', () => {
    expect(countMap(days([['2026-12-01', 2]])).get('2026-12-01')).toBe(2)
  })

  it('keys weeks by their ISO Monday', () => {
    expect(weekKey('2026-12-13')).toBe('2026-12-07')
    const w = weekTotals(days([['2026-12-07', 1], ['2026-12-09', 2], ['2026-12-14', 4]]))
    expect(Object.fromEntries(w)).toEqual({ '2026-12-07': 3, '2026-12-14': 4 })
  })

  it('counts met days for a daily goal (partial days are not met)', () => {
    const d = days([['2026-12-01', 2], ['2026-12-02', 5], ['2026-12-03', 7]])
    expect(metPeriods(d, 5, 'day')).toBe(2)
    expect(metPeriods(d, 5, 'day', '2026-11')).toBe(0)
  })

  it('ignores goals met on rest days', () => {
    // Mon Dec 7 met, Tue Dec 8 met (rest day on a Mon/Wed/Fri schedule).
    const d = days([['2026-12-07', 1], ['2026-12-08', 1]])
    expect(metPeriods(d, 1, 'day', '', [0, 2, 4])).toBe(1)
    expect(metPeriods(d, 1, 'day')).toBe(2)
  })

  it('ignores goals met on paused days', () => {
    const d = days([['2026-12-07', 1], ['2026-12-08', 1], ['2026-12-09', 1]])
    const pauses = [{ start: '2026-12-08', end: '2026-12-08' }]
    expect(metPeriods(d, 1, 'day', '', undefined, pauses)).toBe(2)
    expect(isPaused(pauses, '2026-12-08')).toBe(true)
    expect(isPaused(pauses, '2026-12-09')).toBe(false)
    expect(isPaused(undefined, '2026-12-09')).toBe(false)
  })

  it('counts met weeks, dated by their Thursday', () => {
    // Week of Mon Nov 30 is met (1 + 2) and mostly in December.
    const d = days([['2026-12-01', 1], ['2026-12-03', 2], ['2026-12-08', 1]])
    expect(metPeriods(d, 3, 'week')).toBe(1)
    expect(metPeriods(d, 3, 'week', '2026-12')).toBe(1)
    expect(metPeriods(d, 3, 'week', '2026-11')).toBe(0)
  })
})
