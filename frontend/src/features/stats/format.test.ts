import { describe, expect, it } from 'vitest'
import { pct, rateFill } from './format'

describe('stats formatting', () => {
  it('formats rates as whole percents, and no data as a dash', () => {
    expect(pct(0.664)).toBe('66%')
    expect(pct(1)).toBe('100%')
    expect(pct(0)).toBe('0%')
    expect(pct(null)).toBe('—')
    expect(pct(undefined)).toBe('—')
  })

  it('shades rates on one hue: none, empty, and stronger with the rate', () => {
    expect(rateFill(null, 'red')).toBe('transparent')
    expect(rateFill(0, 'red')).toBe('var(--surface-2)')
    expect(rateFill(1, 'red')).toContain('red 100%')
    expect(rateFill(0.5, 'red')).toContain('red 59%')
  })
})
