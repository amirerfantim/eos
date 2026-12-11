// Contribution grid. Columns = ISO weeks (Mon–Sun, matching weekly goals),
// newest on the right. Cells sized to fit the container — no sideways scroll on
// a phone; older history pages in with the arrows or a horizontal swipe.
//
// Shading follows goal progress, not "has a row": an empty day is blank, a
// partial day is a tint whose strength tracks count/target, and a met day glows.
// Weekly goals shade each day by its share and add a bar under the column that
// fills toward — and lights up at — the week's target.
//
// Tapping: a binary habit (target 1) toggles the day. A counted habit selects
// the day and opens an editor row with an exact −/+ stepper, so a tap can never
// wipe partial progress.

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check, ChevronLeft, ChevronRight, Minus, NotebookPen, Plus, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DayCount, Pause } from '../../api/types'
import { addDays, isoDate, parseISO, prettyDate, startOfISOWeek } from '../../lib/date'
import { countMap, fraction, isPaused, type Period, weekTotals } from './progress'

interface Props {
  days: DayCount[]
  today: Date
  target: number
  period: Period
  /** display label for the count ("glasses"); defaults to "times" */
  unit?: string | null
  /** scheduled weekdays (0 = Mon) of a daily goal; other days are rest days */
  schedule?: number[]
  /** paused stretches — drawn hatched in the habit's colour (they don't count) */
  pauses?: Pause[]
  /** habit accent */
  color: string
  /** earliest day with loaded data — paging stops here */
  earliest: Date
  /** view only (archived habits): cells show progress but don't edit */
  readOnly?: boolean
  /** days that have a note — drawn with a small dot */
  noted?: Set<string>
  /** open the note composer for a day (from the day editor) */
  onNote?: (date: string) => void
  onSet: (date: string, count: number) => void
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Mon', '', 'Wed', '', 'Fri', '', '']
const LABEL_W = 26
const GAP = 3
const MIN_CELL = 17 // comfortable tap target on a phone
const MAX_CELL = 22
const MAX_WEEKS = 26
const PAD = 4 // room for cell outlines inside the clipping box

/** Weeks that fit `width` at ≥ MIN_CELL, and the cell size that fills it. */
function fit(width: number) {
  const avail = Math.max(0, width - LABEL_W) + GAP
  const weeks = Math.max(6, Math.min(MAX_WEEKS, Math.floor(avail / (MIN_CELL + GAP))))
  const cell = Math.max(10, Math.min(MAX_CELL, Math.floor(avail / weeks - GAP)))
  return { weeks, cell }
}

export function Heatmap({ days, today, target, period, unit, schedule, pauses, color, earliest, readOnly = false, noted, onNote, onSet }: Props) {
  const reduce = useReducedMotion()
  const binary = target === 1
  const weekly = period === 'week'
  const unitLabel = unit || 'times'

  // ---- sizing: measure the container, derive weeks + cell size ----------
  const boxRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    setWidth(el.clientWidth)
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const { weeks, cell } = fit(width || 320)
  // Until measured, `fit` uses a guess; drawing then would swap grids (with a
  // page-slide) the moment the real width arrives. Wait for the real width.
  const measured = width > 0

  // ---- paging (0 = the window ending this week) ----------------------------
  const [page, setPage] = useState(0)
  const [dir, setDir] = useState(0) // -1 older, +1 newer — drives the slide
  const thisWeek = startOfISOWeek(today)
  const earliestWeek = startOfISOWeek(earliest)
  const lastWeekStart = addDays(thisWeek, -page * weeks * 7)
  const firstWeekStart = addDays(lastWeekStart, -(weeks - 1) * 7)
  const canOlder = firstWeekStart > earliestWeek
  const canNewer = page > 0
  const go = (d: -1 | 1) => {
    if ((d < 0 && !canOlder) || (d > 0 && !canNewer)) return
    setDir(d)
    setPage((p) => p - d)
  }

  const todayStr = isoDate(today)
  const earliestStr = isoDate(earliest)
  const counts = useMemo(() => countMap(days), [days])
  const weekSum = useMemo(() => weekTotals(days), [days])
  const [selected, setSelected] = useState<string | null>(null)

  // Latest value per day, written synchronously on each tap, so two taps that
  // land before a re-render still step 2 → 3 → 4 (not 2 → 3 → 3). Cleared
  // whenever fresh data arrives, which by then already includes those taps.
  const pending = useRef(new Map<string, number>())
  useEffect(() => pending.current.clear(), [days])
  const current = (iso: string) => pending.current.get(iso) ?? counts.get(iso) ?? 0
  const setDay = (iso: string, next: number) => {
    const n = Math.max(0, Math.min(999, next))
    pending.current.set(iso, n)
    onSet(iso, n)
  }

  const columns = Array.from({ length: weeks }, (_, w) => {
    const weekStart = addDays(firstWeekStart, w * 7)
    return Array.from({ length: 7 }, (_, d) => addDays(weekStart, d))
  })
  // Month label on the column where a month begins (first column always).
  // A label needs ~2 columns of room, so drop one whose next label is closer
  // (e.g. a window that opens on Aug 31 shows "Sep", not "Aug Sep").
  const monthLabels = columns
    .map((col, i) => {
      const m = col[0].getMonth()
      const prev = i > 0 ? columns[i - 1][0].getMonth() : -1
      return m !== prev ? MONTHS[m] : ''
    })
    .map((label, i, all) => (label && (all[i + 1] || all[i + 2]) ? '' : label))
  const rangeLabel = `${fmtShort(columns[0][0])} – ${fmtShort(min(columns[weeks - 1][6], today))}`

  const doneBg = `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 55%, white))`
  const doneGlow = `0 0 8px -1px ${color}`
  const isRest = (date: Date) => !!schedule && !schedule.includes((date.getDay() + 6) % 7)
  // Rest day with nothing logged: soft diagonal hatch, so it reads "off", not "missed".
  const restStyle: React.CSSProperties = {
    background:
      'repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in srgb, var(--line) 90%, transparent) 3px 4px)',
    boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--line) 70%, transparent)',
  }
  // Paused day with nothing logged: the same hatch, tinted with the habit colour.
  const pausedStyle: React.CSSProperties = {
    background: `repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in srgb, ${color} 45%, transparent) 3px 4px)`,
    boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 35%, transparent)`,
  }
  const cellStyle = (count: number): React.CSSProperties => {
    const f = fraction(count, target)
    // A daily goal "glows" only when met; a weekly habit's day can't be met on
    // its own, so its day shading tops out at a strong tint (the bar shows the
    // week's verdict).
    if (!weekly && count >= target) return { background: doneBg, boxShadow: doneGlow }
    if (count <= 0) return { background: 'var(--surface-2)', boxShadow: 'inset 0 0 0 1px var(--line)' }
    const pct = Math.round(22 + 50 * f)
    return {
      background: `color-mix(in srgb, ${color} ${pct}%, var(--surface-2))`,
      boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 45%, transparent)`,
    }
  }

  const tapDay = (iso: string) => {
    if (readOnly) return
    if (binary) {
      setDay(iso, current(iso) > 0 ? 0 : 1)
      return
    }
    setSelected((s) => (s === iso ? null : iso))
  }

  const sel = selected && selected <= todayStr ? selected : null
  const selCount = sel ? (counts.get(sel) ?? 0) : 0
  const selShort = sel ? fmtShort(parseISO(sel)) : ''
  const selWeek = sel ? (weekSum.get(isoDate(startOfISOWeek(parseISO(sel)))) ?? 0) : 0

  const gridW = LABEL_W + weeks * (cell + GAP) - GAP

  return (
    <div ref={boxRef} className="w-full">
      {/* range + paging */}
      <div className="mb-2 flex items-center justify-between">
        <span className="nums text-[0.72rem] text-muted">{rangeLabel}</span>
        <div className="flex items-center gap-1">
          <PageBtn label="Older" disabled={!canOlder} onClick={() => go(-1)}>
            <ChevronLeft size={16} />
          </PageBtn>
          <PageBtn label="Newer" disabled={!canNewer} onClick={() => go(1)}>
            <ChevronRight size={16} />
          </PageBtn>
        </div>
      </div>

      {/* clip the page slide, with a few px of room so the today/selected
          outline on edge cells isn't cut off */}
      <div className="overflow-hidden" style={{ width: gridW + 2 * PAD, maxWidth: `calc(100% + ${2 * PAD}px)`, padding: PAD, margin: -PAD }}>
        <AnimatePresence initial={false} mode="popLayout" custom={dir}>
          {measured && (
          <motion.div
            key={page}
            custom={dir}
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: dir * -28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: dir * 28 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            // Horizontal swipe pages; vertical scroll stays native (pan-y).
            drag={reduce ? false : 'x'}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.18}
            dragSnapToOrigin
            onDragEnd={(_, info) => {
              if (info.offset.x > 48) go(-1)
              else if (info.offset.x < -48) go(1)
            }}
            className="flex flex-col gap-1.5"
            style={{ touchAction: 'pan-y' }}
          >
            {/* month row */}
            <div className="flex" style={{ gap: GAP, paddingLeft: LABEL_W }}>
              {monthLabels.map((label, i) => (
                <div
                  key={i}
                  className="nums text-[0.6rem] text-muted"
                  style={{ width: cell, flex: 'none', overflow: 'visible', whiteSpace: 'nowrap' }}
                >
                  {label}
                </div>
              ))}
            </div>

            <div className="flex" style={{ gap: GAP }}>
              {/* weekday labels */}
              <div className="flex flex-none flex-col" style={{ gap: GAP, width: LABEL_W - GAP }}>
                {WEEKDAYS.map((d, i) => (
                  <div key={i} className="nums text-[0.55rem] text-muted" style={{ height: cell, lineHeight: `${cell}px` }}>
                    {d}
                  </div>
                ))}
              </div>

              {/* week columns */}
              {columns.map((col) => {
                const wk = isoDate(col[0])
                const wTotal = weekSum.get(wk) ?? 0
                const wFrac = fraction(wTotal, target)
                const wMet = wTotal >= target
                return (
                  <div key={wk} className="flex flex-none flex-col" style={{ gap: GAP, width: cell }}>
                    {col.map((date) => {
                      const iso = isoDate(date)
                      // Future days, and days older than the loaded history,
                      // are inert (an edit there couldn't be shown back).
                      const future = iso > todayStr || iso < earliestStr
                      const count = counts.get(iso) ?? 0
                      const isSel = iso === sel
                      const rest = isRest(date)
                      const paused = isPaused(pauses, iso)
                      const label = `${prettyDate(date)} — ${
                        binary ? (count > 0 ? 'done' : 'not done') : weekly ? `${count} ${unitLabel} (goal ${target} a week)` : `${count} of ${target}`
                      }${paused ? ', paused' : rest ? ', rest day' : ''}${noted?.has(iso) ? ', has a note' : ''}`
                      return (
                        <motion.button
                          key={iso}
                          type="button"
                          aria-label={future ? prettyDate(date) : label}
                          aria-pressed={binary ? count > 0 : isSel}
                          title={future ? undefined : label}
                          disabled={future || readOnly}
                          onClick={() => !future && tapDay(iso)}
                          whileHover={future || readOnly ? undefined : { scale: 1.18 }}
                          whileTap={future || readOnly ? undefined : { scale: 0.88 }}
                          className="relative rounded-[4px]"
                          style={{
                            width: cell,
                            height: cell,
                            cursor: future || readOnly ? 'default' : 'pointer',
                            opacity: future ? 0.22 : 1,
                            ...(count > 0 ? cellStyle(count) : paused ? pausedStyle : rest ? restStyle : cellStyle(count)),
                            outline: isSel ? `2px solid ${color}` : iso === todayStr ? '1.5px solid var(--ink-muted)' : 'none',
                            outlineOffset: isSel ? 1.5 : 1,
                          }}
                        >
                          {noted?.has(iso) && (
                            // a note on this day
                            <span
                              aria-hidden
                              className="absolute right-[2px] top-[2px] rounded-full"
                              style={{ width: 4, height: 4, background: 'var(--ink)', boxShadow: '0 0 0 1px var(--surface)' }}
                            />
                          )}
                        </motion.button>
                      )
                    })}
                    {/* weekly goals: the week's verdict under its column */}
                    {weekly && (
                      <div
                        className="mt-0.5 h-[3px] overflow-hidden rounded-full"
                        style={{ background: 'var(--line)' }}
                        aria-hidden
                      >
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${wFrac * 100}%`,
                            background: wMet ? doneBg : `color-mix(in srgb, ${color} 55%, transparent)`,
                            boxShadow: wMet ? doneGlow : undefined,
                          }}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* day editor — counted habits */}
      <AnimatePresence initial={false}>
        {!binary && sel && (
          <motion.div
            key="editor"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
            className="overflow-hidden"
          >
            {/* Two rows so nothing gets squeezed on a phone: the day on top,
                the controls below. */}
            <div
              className="mt-3 rounded-2xl border p-2.5 pl-3.5"
              style={{ background: 'var(--surface-2)', borderColor: `color-mix(in srgb, ${color} 35%, var(--line))` }}
            >
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-semibold text-ink">
                    {parseISO(sel).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                  </span>
                  <span className="nums ml-2 text-[0.7rem] text-muted">
                    {weekly ? `week ${selWeek}/${target}${selWeek >= target ? ' ✓' : ''}` : selCount >= target ? 'goal met' : `${unitLabel}`}
                  </span>
                </div>
                <EditBtn label="Close editor" onClick={() => setSelected(null)} subtle>
                  <X size={14} />
                </EditBtn>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <EditBtn label={`One less on ${selShort}`} disabled={selCount <= 0} onClick={() => setDay(sel, current(sel) - 1)}>
                  <Minus size={15} />
                </EditBtn>
                <div className="nums min-w-[3.4rem] text-center text-sm font-semibold tabular-nums" aria-live="polite">
                  <span style={{ color: !weekly && selCount >= target ? color : 'var(--ink)' }}>{selCount}</span>
                  <span className="text-muted">/{target}</span>
                </div>
                <EditBtn label={`One more on ${selShort}`} disabled={selCount >= 999} onClick={() => setDay(sel, current(sel) + 1)} color={color}>
                  <Plus size={15} />
                </EditBtn>
                <span className="flex-1" />
                {!weekly && (
                  <EditBtn
                    label={selCount >= target ? `Clear ${selShort}` : `Fill ${selShort} to goal`}
                    onClick={() => setDay(sel, current(sel) >= target ? 0 : target)}
                  >
                    {selCount >= target ? <X size={15} /> : <Check size={15} />}
                  </EditBtn>
                )}
                {onNote && (
                  <EditBtn label={`Note for ${selShort}`} onClick={() => onNote(sel)}>
                    <NotebookPen size={15} />
                  </EditBtn>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* legend */}
      <div className="nums mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.6rem] text-muted">
        <span>Less</span>
        {[0, 1 / 3, 2 / 3].map((f) => (
          <span key={f} className="rounded-[3px]" style={{ width: 11, height: 11, ...cellStyle(f * target) }} />
        ))}
        <span className="rounded-[3px]" style={{ width: 11, height: 11, background: doneBg }} />
        <span>{weekly ? 'More' : 'Met'}</span>
        {schedule && schedule.length < 7 && (
          <>
            <span className="ml-1 rounded-[3px]" style={{ width: 11, height: 11, ...restStyle }} />
            <span>Rest</span>
          </>
        )}
        {pauses?.some((p) => p.start <= todayStr && p.end >= isoDate(columns[0][0])) && (
          <>
            <span className="ml-1 rounded-[3px]" style={{ width: 11, height: 11, ...pausedStyle }} />
            <span>Paused</span>
          </>
        )}
        <span className="ml-auto">{readOnly ? 'Read-only' : binary ? 'Tap a day to toggle' : 'Tap a day to edit'}</span>
      </div>
    </div>
  )
}

function fmtShort(d: Date) {
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}
function min(a: Date, b: Date) {
  return a < b ? a : b
}

function PageBtn({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <motion.button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      whileTap={disabled ? undefined : { scale: 0.9 }}
      className="grid h-8 w-8 place-items-center rounded-full text-muted transition-opacity hover:bg-line/60 disabled:opacity-30"
    >
      {children}
    </motion.button>
  )
}

function EditBtn({
  label,
  disabled,
  onClick,
  children,
  color,
  subtle,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
  color?: string
  subtle?: boolean
}) {
  return (
    <motion.button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      whileTap={disabled ? undefined : { scale: 0.86 }}
      className={`grid flex-none place-items-center rounded-full transition-opacity disabled:opacity-30 ${subtle ? 'h-8 w-8 text-muted' : 'h-9 w-9'}`}
      style={
        subtle
          ? undefined
          : color
            ? { background: color, color: 'var(--btn-ink)' }
            : { background: 'var(--surface)', color: 'var(--ink)', boxShadow: 'inset 0 0 0 1px var(--line)' }
      }
    >
      {children}
    </motion.button>
  )
}
