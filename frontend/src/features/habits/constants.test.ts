import { describe, expect, it } from 'vitest'
import { formatGoal, formatSchedule, isScheduledOn } from './constants'

describe('weekday schedule helpers', () => {
  it('names common schedules', () => {
    expect(formatSchedule([0, 1, 2, 3, 4, 5, 6])).toBe('every day')
    expect(formatSchedule([4, 3, 2, 1, 0])).toBe('weekdays')
    expect(formatSchedule([6, 5])).toBe('weekends')
    expect(formatSchedule([4, 0, 2])).toBe('Mon, Wed, Fri')
  })

  it('checks a date against the schedule (Monday = 0)', () => {
    expect(isScheduledOn([0, 2, 4], new Date(2026, 11, 7))).toBe(true) // Mon
    expect(isScheduledOn([0, 2, 4], new Date(2026, 11, 8))).toBe(false) // Tue
    expect(isScheduledOn([6], new Date(2026, 11, 13))).toBe(true) // Sun
  })

  it('adds the schedule to a daily goal only when it is not every day', () => {
    expect(formatGoal(1, 'day', null, [0, 2, 4])).toBe('1 × per day · Mon, Wed, Fri')
    expect(formatGoal(1, 'day', null, [0, 1, 2, 3, 4, 5, 6])).toBe('1 × per day')
    expect(formatGoal(3, 'week', null, [0])).toBe('3 × per week')
  })
})
