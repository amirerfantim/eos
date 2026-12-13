import { describe, expect, it } from 'vitest'
import type { Habit } from '../../api/types'
import { badges, milestoneReached, nextBadge } from './milestones'

const habit = (o: Partial<Habit> = {}) =>
  ({
    period: 'day', target: 1, scheduled_today: true, paused_today: false,
    done_today: false, count_today: 0, current_streak: 6, best_streak: 6, ...o,
  }) as Habit

describe('milestones', () => {
  it('earns badges from the best streak, so a broken streak keeps them', () => {
    const h = habit({ current_streak: 2, best_streak: 31 })
    expect(badges(h).filter((b) => b.earned).map((b) => b.at)).toEqual([7, 30])
    expect(nextBadge(h)).toEqual({ at: 100, left: 98 })
    expect(nextBadge(habit({ best_streak: 400 }))).toBeNull()
  })

  it('uses weeks for weekly goals', () => {
    expect(badges(habit({ period: 'week', best_streak: 12 })).map((b) => b.earned)).toEqual([true, true, false, false])
  })

  it('is reached by the tap that completes the 7th day', () => {
    expect(milestoneReached(habit(), 1)).toBe(7)
    expect(milestoneReached(habit({ current_streak: 5 }), 1)).toBeNull()
    expect(milestoneReached(habit({ current_streak: 7 }), 1)).toBeNull()
    expect(milestoneReached(habit({ target: 3 }), 2)).toBeNull() // not there yet
  })

  it('also works once the preview has updated the habit', () => {
    expect(milestoneReached(habit({ target: 3, count_today: 3, done_today: true, current_streak: 7 }), 3)).toBe(7)
    expect(milestoneReached(habit({ done_today: true, current_streak: 7 }), 0)).toBeNull() // un-done
  })

  it('never celebrates a day that does not count', () => {
    expect(milestoneReached(habit({ scheduled_today: false }), 1)).toBeNull()
    expect(milestoneReached(habit({ paused_today: true }), 1)).toBeNull()
    expect(milestoneReached(habit({ period: 'week', paused_today: true, current_streak: 3 }), 1)).toBe(4)
  })
})
