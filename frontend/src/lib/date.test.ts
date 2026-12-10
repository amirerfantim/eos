import { describe, expect, it } from 'vitest'
import { addDays, dateOnly, isoDate, parseISO, startOfISOWeek, startOfWeek } from './date'

describe('date helpers', () => {
  it('formats a local date without a UTC shift', () => {
    expect(isoDate(new Date(2026, 11, 10, 23, 59))).toBe('2026-12-10')
    expect(isoDate(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01')
  })

  it('parses YYYY-MM-DD as local midnight and round-trips', () => {
    const d = parseISO('2026-03-29') // DST change day in Europe
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 2, 29, 0])
    expect(isoDate(d)).toBe('2026-03-29')
  })

  it('adds days across months, years and DST', () => {
    expect(isoDate(addDays(parseISO('2026-12-31'), 1))).toBe('2027-01-01')
    expect(isoDate(addDays(parseISO('2026-03-28'), 2))).toBe('2026-03-30')
    expect(isoDate(addDays(parseISO('2026-03-01'), -1))).toBe('2026-02-28')
  })

  it('finds week starts (Sunday, and ISO Monday)', () => {
    const thu = parseISO('2026-12-10')
    expect(isoDate(startOfWeek(thu))).toBe('2026-12-06')
    expect(isoDate(startOfISOWeek(thu))).toBe('2026-12-07')
    // A Sunday belongs to the ISO week that started the Monday before.
    expect(isoDate(startOfISOWeek(parseISO('2026-12-13')))).toBe('2026-12-07')
    expect(isoDate(startOfISOWeek(parseISO('2026-12-07')))).toBe('2026-12-07')
  })

  it('takes the date part of a datetime', () => {
    expect(dateOnly('2026-12-01T00:00:00Z')).toBe('2026-12-01')
  })
})
