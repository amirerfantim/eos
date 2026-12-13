import { describe, expect, it } from 'vitest'
import type { Habit } from '../../api/types'
import { challengeFinished, challengeOn, lastDay, leftLabel } from './challenge'

const challenge = { start: '2026-12-10', end: '2027-01-08', met: 24, due: 28 }

describe('challenge', () => {
  it('counts the first day as day 1', () => {
    expect(lastDay('2026-12-10', 30)).toBe('2027-01-08')
    expect(challengeOn({ challenge }, '2026-12-10')).toEqual({ state: 'running', day: 1, total: 30, left: 29 })
    expect(challengeOn({ challenge }, '2027-01-08')).toEqual({ state: 'running', day: 30, total: 30, left: 0 })
  })

  it('survives a clock change', () => {
    const c = { start: '2026-10-20', end: '2026-11-02', met: 0, due: 0 }
    expect(challengeOn({ challenge: c }, '2026-11-01')).toMatchObject({ day: 13, total: 14, left: 1 })
  })

  it('is over the day after, and unknown before it began', () => {
    expect(challengeOn({ challenge }, '2027-01-09')).toEqual({ state: 'over', total: 30, met: 24, due: 28 })
    expect(challengeOn({ challenge }, '2026-12-09')).toBeNull()
    expect(challengeOn({ challenge: null }, '2026-12-10')).toBeNull()
    expect(challengeOn({}, '2026-12-10')).toBeNull() // saved by an older version
  })

  it('words what is left', () => {
    expect([0, 1, 18].map(leftLabel)).toEqual(['last day', '1 day left', '18 days left'])
  })

  it('finishes when the last day is done', () => {
    const h = { challenge, target: 2, scheduled_today: true, paused_today: false } as Habit
    expect(challengeFinished(h, 2, '2027-01-08')).toBe(true)
    expect(challengeFinished(h, 1, '2027-01-08')).toBe(false)
    expect(challengeFinished(h, 2, '2027-01-07')).toBe(false)
    expect(challengeFinished({ ...h, paused_today: true }, 2, '2027-01-08')).toBe(false)
  })
})
