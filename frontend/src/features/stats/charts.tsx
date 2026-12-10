// Small, dependency-free charts for the stats view. Inline SVG/HTML sized from
// the measured container width, so bar thickness, gaps and text stay true at
// any screen size (nothing is scaled by a viewBox).
//
// Conventions (see the dataviz guide): one series → no legend, the card title
// says what's plotted; bars ≤ 24px with a 4px rounded top and a square base;
// recessive hairline grid; text always in text inks, never the series color;
// every mark has a tap/hover tooltip; each chart carries a screen-reader table.

import { motion, useReducedMotion } from 'framer-motion'
import { useState } from 'react'
import { pct, rateFill, useWidth } from './format'

/** Bar path with a 4px rounded data-end (top) and a square base. */
function barPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

export interface BarDatum {
  key: string
  /** axis label (may be '' to skip) */
  tick: string
  /** tooltip / table label */
  label: string
  rate: number | null
  /** e.g. the current, unfinished period */
  note?: string
}

const AXIS_W = 30
const TICK_H = 18

/** Vertical bars of a 0..1 rate. `emphasis` picks one bar to draw at full
 *  strength while the rest step back (used for "best weekday"). */
export function RateBars({
  data,
  color,
  height = 150,
  emphasis,
  caption,
}: {
  data: BarDatum[]
  color: string
  height?: number
  emphasis?: number
  caption: string
}) {
  const reduce = useReducedMotion()
  const [ref, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const plotW = Math.max(40, width - AXIS_W)
  const plotH = height - TICK_H
  const band = plotW / Math.max(1, data.length)
  const barW = Math.max(3, Math.min(24, band - 2))
  const y = (r: number) => plotH - r * (plotH - 4)

  const tip = active != null ? data[active] : null
  const tipX = active != null ? AXIS_W + band * active + band / 2 : 0

  return (
    <div ref={ref} className="relative w-full select-none" onPointerLeave={() => setActive(null)}>
      <svg width={width} height={height} role="img" aria-label={caption} className="block overflow-visible">
        {/* grid + y ticks: 0 / 50 / 100% */}
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={AXIS_W} x2={width} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={AXIS_W - 6} y={y(t)} dy="0.32em" textAnchor="end" className="nums" fontSize={10} fill="var(--ink-muted)">
              {t * 100}%
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const cx = AXIS_W + band * i + band / 2
          const dim = emphasis != null && emphasis !== i
          const isActive = active === i
          return (
            <g key={d.key}>
              {d.rate == null ? (
                // no data: a quiet marker on the baseline, not a zero bar
                <circle cx={cx} cy={plotH - 1.5} r={1.5} fill="var(--ink-muted)" opacity={0.45} />
              ) : (
                d.rate > 0 && (
                  <motion.path
                    d={barPath(cx - barW / 2, y(d.rate), barW, plotH - y(d.rate))}
                    fill={color}
                    initial={reduce ? false : { scaleY: 0, opacity: 0 }}
                    animate={{ scaleY: 1, opacity: dim ? 0.38 : isActive || active == null ? 1 : 0.6 }}
                    transition={{ duration: reduce ? 0 : 0.55, delay: reduce ? 0 : i * 0.018, ease: [0.2, 0.8, 0.2, 1] }}
                    style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }}
                  />
                )
              )}
              {d.tick && (
                <text x={cx} y={height - 3} textAnchor="middle" className="nums" fontSize={10} fill="var(--ink-muted)">
                  {d.tick}
                </text>
              )}
              {/* hit target: the whole band, taller than the mark */}
              <rect
                x={AXIS_W + band * i}
                y={0}
                width={band}
                height={plotH}
                fill="transparent"
                onPointerEnter={() => setActive(i)}
                onPointerDown={() => setActive(i)}
              />
            </g>
          )
        })}
        {/* emphasis label: the one value worth printing */}
        {emphasis != null && data[emphasis]?.rate != null && (
          <text
            x={AXIS_W + band * emphasis + band / 2}
            y={y(data[emphasis].rate!) - 6}
            textAnchor="middle"
            className="nums"
            fontSize={11}
            fontWeight={600}
            fill="var(--ink)"
          >
            {pct(data[emphasis].rate)}
          </text>
        )}
      </svg>

      {tip && (
        <div
          className="nums pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[0.72rem] shadow-lg"
          style={{
            left: Math.min(Math.max(tipX, 70), width - 70),
            background: 'var(--surface)',
            borderColor: 'var(--line)',
            color: 'var(--ink)',
          }}
        >
          <span className="text-muted">{tip.label}</span> · <b>{pct(tip.rate)}</b>
          {tip.note && <span className="text-muted"> · {tip.note}</span>}
        </div>
      )}

      <table className="sr-only">
        <caption>{caption}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.key}>
              <th scope="row">{d.label}</th>
              <td>{pct(d.rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A year as 12 small month calendars (Mon-first). Reads on a phone where a
 *  53-column strip can't: 3 months across at 360px, 4 on wider screens. */
export function YearMonths({ days, color }: { days: { date: string; rate: number | null }[]; color: string }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<string | null>(null)
  const cols = width >= 480 ? 4 : 3
  const gapX = 14
  const monthW = (width - gapX * (cols - 1)) / cols
  const cell = Math.floor((monthW - 6 * 2) / 7)

  // Group by month, keeping order.
  const months: { key: string; label: string; first: Date; days: typeof days }[] = []
  for (const d of days) {
    const key = d.date.slice(0, 7)
    let m = months[months.length - 1]
    if (!m || m.key !== key) {
      const [yy, mm] = key.split('-').map(Number)
      m = { key, label: `${MONTHS[mm - 1]}${mm === 1 ? ` ${yy}` : ''}`, first: new Date(yy, mm - 1, 1), days: [] }
      months.push(m)
    }
    m.days.push(d)
  }
  const activeDay = active ? days.find((d) => d.date === active) : null

  return (
    <div ref={ref} className="w-full">
      <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, columnGap: gapX, rowGap: 14 }}>
        {months.map((m) => {
          const lead = (m.first.getDay() + 6) % 7 // blanks before the 1st (Mon-first)
          return (
            <div key={m.key}>
              <div className="nums mb-1.5 text-[0.66rem] text-muted">{m.label}</div>
              <div className="grid" style={{ gridTemplateColumns: `repeat(7, ${cell}px)`, gap: 2 }}>
                {Array.from({ length: lead }, (_, i) => (
                  <span key={`b${i}`} style={{ width: cell, height: cell }} />
                ))}
                {m.days.map((d) => (
                  <button
                    key={d.date}
                    type="button"
                    aria-label={`${d.date}: ${d.rate == null ? 'no habits' : pct(d.rate)}`}
                    title={`${d.date} · ${d.rate == null ? 'no habits' : pct(d.rate)}`}
                    onPointerEnter={() => setActive(d.date)}
                    onClick={() => setActive(d.date)}
                    className="rounded-[2px]"
                    style={{
                      width: cell,
                      height: cell,
                      background: rateFill(d.rate, color),
                      boxShadow:
                        d.rate == null
                          ? 'inset 0 0 0 1px color-mix(in srgb, var(--line) 60%, transparent)'
                          : d.rate <= 0
                            ? 'inset 0 0 0 1px var(--line)'
                            : undefined,
                      outline: active === d.date ? '1.5px solid var(--ink)' : 'none',
                      outlineOffset: 1,
                    }}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </div>
      {/* readout + legend */}
      <div className="nums mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.66rem] text-muted">
        <span>0%</span>
        {[0, 0.25, 0.5, 0.75, 1].map((r) => (
          <span key={r} className="rounded-[2px]" style={{ width: 10, height: 10, background: rateFill(r, color), boxShadow: r === 0 ? 'inset 0 0 0 1px var(--line)' : undefined }} />
        ))}
        <span>100%</span>
        <span className="ml-auto text-ink" aria-live="polite">
          {activeDay
            ? `${new Date(activeDay.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${activeDay.rate == null ? 'no habits' : pct(activeDay.rate)}`
            : ''}
        </span>
      </div>
    </div>
  )
}
