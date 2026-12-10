// Shared helpers for the stats charts (kept out of the component file so
// React fast refresh stays happy).

import { useLayoutEffect, useRef, useState } from 'react'

export const pct = (r: number | null | undefined) => (r == null ? '—' : `${Math.round(r * 100)}%`)

/** Width of an element, kept current with a ResizeObserver. */
export function useWidth<T extends HTMLElement>(fallback = 320) {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w || fallback] as const
}

/** Fill for a 0..1 rate on the sequential (single-hue) scale. */
export function rateFill(rate: number | null, color: string) {
  if (rate == null) return 'transparent'
  if (rate <= 0) return 'var(--surface-2)'
  return `color-mix(in srgb, ${color} ${Math.round(18 + 82 * rate)}%, var(--surface-2))`
}
