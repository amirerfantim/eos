// Statistics: completion rate over time, best weekdays, totals & records, and
// the year at a glance. Every number comes from GET /stats, which uses the
// rings' own partial-credit rule — so this screen and the date strip agree.
//
// One filter (All habits / one habit) drives every card. Archived habits are
// included: their history is real.

import { AnimatePresence, motion } from 'framer-motion'
import { Archive, CalendarRange, ChevronLeft, Flame, Hash, Target, Trophy } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { HabitStats, PeriodRate, RateSeries, StatsOverview } from '../../api/types'
import { listContainer, listItem, overlay } from '../../lib/motion'
import { useExitingPointerStyle, useFrozenWhileExiting } from '../../lib/presence'
import { useScrollLock } from '../../lib/scrollLock'
import { useDialogFocus } from '../../lib/a11y'
import { isWaitingForConnection } from '../../lib/offline'
import { MoodPanel } from '../mood/MoodPanel'
import { RateBars, YearMonths, type BarDatum } from './charts'
import { pct } from './format'
import { useStats } from './queries'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

interface Props {
  open: boolean
  onClose: () => void
}

export function StatsView({ open, onClose }: Props) {
  // Lock follows `open`, not the sheet's mount: it releases the moment the
  // user closes, even before the exit animation ends.
  useScrollLock(open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>{open && <Sheet key="stats" onClose={onClose} />}</AnimatePresence>,
    document.body,
  )
}

function Sheet({ onClose }: { onClose: () => void }) {
  const query = useStats(true)
  // Content is frozen while closing (see lib/presence).
  const { data, isLoading, isError, fetchStatus } = useFrozenWhileExiting(query)
  const exiting = useExitingPointerStyle()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)

  return (
    <motion.div
      ref={dialogRef}
      aria-modal="true"
      className="fixed inset-0 z-[80] flex justify-center overflow-y-auto overscroll-contain outline-none"
      variants={overlay}
      initial="hidden"
      animate="show"
      exit="exit"
      role="dialog"
      aria-label="Statistics"
      style={exiting}
    >
      <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={onClose} />
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="relative z-10 my-6 h-fit w-full max-w-lg rounded-[28px] border p-5 sm:p-6"
        style={{ background: 'var(--surface)', borderColor: 'var(--line)', boxShadow: 'var(--shadow)' }}
      >
        <div className="flex items-center gap-3">
          <button
            aria-label="Back"
            onClick={onClose}
            className="grid h-9 w-9 flex-none place-items-center rounded-full text-muted hover:bg-line/60"
          >
            <ChevronLeft size={20} />
          </button>
          <div className="font-display text-xl tracking-tight">Statistics</div>
        </div>

        {isLoading && <div className="mt-10 h-40 animate-pulse rounded-2xl" style={{ background: 'var(--surface-2)' }} />}
        {isError && <p className="mt-8 text-center text-sm text-muted">Couldn’t load statistics.</p>}
        {isWaitingForConnection({ data, fetchStatus }) && (
          <p className="mt-8 text-center text-sm text-muted">You’re offline. Statistics load when you’re back online.</p>
        )}
        {data && <Body data={data} />}
      </motion.div>
    </motion.div>
  )
}

function Body({ data }: { data: StatsOverview }) {
  const [selected, setSelected] = useState<string | null>(null) // null = all habits
  const habit = selected ? (data.habits.find((h) => h.id === selected) ?? null) : null
  const series: RateSeries = habit ?? data.overall
  const color = habit?.color ?? 'var(--accent)'

  if (data.habits.length === 0) {
    return <p className="mt-8 text-center text-sm text-muted">Add a habit to start seeing statistics.</p>
  }

  return (
    <>
      <FilterChips habits={data.habits} selected={selected} onSelect={setSelected} />

      <motion.div variants={listContainer} initial="hidden" animate="show" className="mt-4 flex flex-col gap-3">
        {/* headline rates */}
        <motion.div variants={listItem} className="grid grid-cols-2 gap-3">
          <Tile label="Last 30 days" value={pct(series.rate_30d)} hint="completion rate" />
          <Tile label="All time" value={pct(series.rate_all)} hint={habit ? `since ${fmtDate(habit.started_on)}` : 'completion rate'} />
        </motion.div>

        <RateCard key={`rate-${selected}`} series={series} color={color} today={data.today} name={habit?.name ?? 'All habits'} />
        <WeekdayCard key={`wd-${selected}`} series={series} habit={habit} color={color} />
        {habit ? <HabitRecords habit={habit} /> : <RecordsList habits={data.habits} onSelect={setSelected} />}
        {!habit && (
          <Card title="Mood" subtitle="Last 30 days">
            <MoodPanel today={data.today} />
          </Card>
        )}
        {!habit && (
          <Card title="Year at a glance" subtitle="All habits · each day’s completion rate">
            <YearMonths days={data.year} color="var(--accent)" />
          </Card>
        )}

        <motion.p variants={listItem} className="px-1 text-[0.68rem] leading-relaxed text-muted">
          A habit counts from its start day, and an archived one until its archive day. Partial progress counts
          (3 of 5 = 60%); a met weekly goal counts its whole week. Rates leave out today, which isn’t finished
          yet.
        </motion.p>
      </motion.div>
    </>
  )
}

function FilterChips({ habits, selected, onSelect }: { habits: HabitStats[]; selected: string | null; onSelect: (id: string | null) => void }) {
  return (
    <div className="no-scrollbar -mx-5 mt-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:-mx-6 sm:px-6" role="tablist" aria-label="Filter by habit">
      <Chip active={selected === null} onClick={() => onSelect(null)}>
        All habits
      </Chip>
      {habits.map((h) => (
        <Chip key={h.id} active={selected === h.id} onClick={() => onSelect(h.id)} color={h.color}>
          <span aria-hidden>{h.icon}</span>
          <span className="max-w-[9rem] truncate">{h.name}</span>
          {h.archived_at && <Archive size={11} className="text-muted" aria-label="archived" />}
        </Chip>
      ))}
    </div>
  )
}

function Chip({ active, onClick, color, children }: { active: boolean; onClick: () => void; color?: string; children: React.ReactNode }) {
  return (
    <motion.button
      role="tab"
      aria-selected={active}
      whileTap={{ scale: 0.95 }}
      onClick={onClick}
      className="flex flex-none items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[0.8rem] font-medium transition-colors"
      style={{
        borderColor: active ? `color-mix(in srgb, ${color ?? 'var(--accent)'} 60%, transparent)` : 'var(--line)',
        background: active ? `color-mix(in srgb, ${color ?? 'var(--accent)'} 16%, var(--surface))` : 'var(--surface-2)',
        color: active ? 'var(--ink)' : 'var(--ink-muted)',
      }}
    >
      {children}
    </motion.button>
  )
}

function Card({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <motion.section
      variants={listItem}
      className="rounded-2xl border p-4"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
    >
      <div className="mb-4 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[0.72rem] text-muted">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </motion.section>
  )
}

function Tile({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border p-4" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}>
      <div className="flex items-center gap-1.5 text-[0.72rem] text-muted">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-[1.65rem] font-semibold leading-tight text-ink">{value}</div>
      {hint && <div className="truncate text-[0.68rem] text-muted">{hint}</div>}
    </div>
  )
}

// ---- completion rate over time ---------------------------------------------

function RateCard({ series, color, today, name }: { series: RateSeries; color: string; today: string; name: string }) {
  const [unit, setUnit] = useState<'week' | 'month'>('week')
  const data: BarDatum[] = useMemo(() => {
    const points: PeriodRate[] = unit === 'week' ? series.weekly : series.monthly
    return points.map((p, i) => {
      const d = new Date(p.start + 'T00:00')
      const last = i === points.length - 1
      let tick = ''
      if (unit === 'month') tick = MONTHS[d.getMonth()].slice(0, 1)
      else {
        // label a week column where a month begins (~monthly ticks)
        const prev = i > 0 ? new Date(points[i - 1].start + 'T00:00').getMonth() : -1
        if (d.getMonth() !== prev && i > 0) tick = MONTHS[d.getMonth()]
      }
      return {
        key: p.start,
        tick,
        label: unit === 'week' ? `Week of ${fmtDate(p.start)}` : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`,
        rate: p.rate,
        note: last ? 'so far' : undefined,
      }
    })
  }, [series, unit])

  return (
    <Card
      title={`Completion rate by ${unit}`}
      subtitle={`${name} · last ${unit === 'week' ? '26 weeks' : '12 months'}`}
      action={<Segmented value={unit} onChange={setUnit} options={[['week', 'Weeks'], ['month', 'Months']]} />}
    >
      <RateBars key={unit} data={data} color={color} caption={`Completion rate by ${unit}, ${name}, up to ${today}`} />
    </Card>
  )
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex flex-none rounded-full p-0.5" style={{ background: 'var(--surface)', boxShadow: 'inset 0 0 0 1px var(--line)' }}>
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          aria-pressed={value === v}
          className="relative rounded-full px-3 py-1 text-[0.72rem] font-medium"
          style={{ color: value === v ? 'var(--ink)' : 'var(--ink-muted)' }}
        >
          {value === v && (
            <motion.span
              layoutId="seg-pill"
              className="absolute inset-0 rounded-full"
              style={{ background: 'var(--surface-2)', boxShadow: '0 1px 4px rgba(0,0,0,0.18)' }}
              transition={{ type: 'spring', stiffness: 500, damping: 36 }}
            />
          )}
          <span className="relative">{label}</span>
        </button>
      ))}
    </div>
  )
}

// ---- best weekdays ---------------------------------------------------------

function WeekdayCard({ series, habit, color }: { series: RateSeries; habit: HabitStats | null; color: string }) {
  const wd = series.weekdays
  if (!wd) {
    return (
      <Card title="Best weekdays" subtitle={habit?.name}>
        <p className="text-[0.8rem] text-muted">Weekly goals aren’t judged day by day, so there’s no weekday pattern here.</p>
      </Card>
    )
  }
  const withData = wd.filter((w) => w.rate != null)
  const best = withData.length ? withData.reduce((a, b) => (b.rate! > a.rate! ? b : a)) : null
  const worst = withData.length ? withData.reduce((a, b) => (b.rate! < a.rate! ? b : a)) : null
  const data: BarDatum[] = wd.map((w) => ({
    key: String(w.weekday),
    tick: WEEKDAYS[w.weekday].slice(0, 1),
    label: WEEKDAYS[w.weekday],
    rate: w.rate,
  }))
  const subtitle = best && worst && best.weekday !== worst.weekday
    ? `Best ${WEEKDAYS[best.weekday]} · weakest ${WEEKDAYS[worst.weekday]}`
    : 'Not enough days yet'

  return (
    <Card title="Best weekdays" subtitle={`${habit ? habit.name : 'Daily goals'} · all time · ${subtitle}`}>
      <RateBars data={data} color={color} height={130} emphasis={best && best.rate! > 0 ? best.weekday : undefined} caption="Completion rate by weekday" />
    </Card>
  )
}

// ---- totals & records ------------------------------------------------------

const periodWord = (h: HabitStats, n: number) => (h.period === 'week' ? (n === 1 ? 'week' : 'weeks') : n === 1 ? 'day' : 'days')
const unitWord = (h: HabitStats) => h.unit || (h.total_count === 1 ? 'time' : 'times')

function HabitRecords({ habit }: { habit: HabitStats }) {
  return (
    <motion.div variants={listItem} className="grid grid-cols-2 gap-3">
      <Tile icon={<Hash size={13} />} label="Total" value={habit.total_count.toLocaleString()} hint={unitWord(habit)} />
      <Tile icon={<Target size={13} />} label="Goal met" value={String(habit.met)} hint={periodWord(habit, habit.met)} />
      <Tile icon={<Trophy size={13} />} label="Best streak" value={String(habit.best_streak)} hint={`${periodWord(habit, habit.best_streak)} · now ${habit.current_streak}`} />
      <Tile
        icon={<CalendarRange size={13} />}
        label="Best month"
        value={habit.best_month ? fmtMonth(habit.best_month.month) : '—'}
        hint={habit.best_month ? `goal met ${habit.best_month.met} ${periodWord(habit, habit.best_month.met)}` : 'no goal met yet'}
      />
    </motion.div>
  )
}

function RecordsList({ habits, onSelect }: { habits: HabitStats[]; onSelect: (id: string) => void }) {
  return (
    <Card title="Totals & records" subtitle="All time · tap a habit for its charts">
      <ul className="-my-1 divide-y" style={{ borderColor: 'var(--line)' }}>
        {habits.map((h) => (
          <li key={h.id} style={{ borderColor: 'var(--line)' }}>
            <button onClick={() => onSelect(h.id)} className="flex w-full items-center gap-3 py-2.5 text-left">
              <span
                className="grid h-9 w-9 flex-none place-items-center rounded-[11px] text-base"
                style={{ background: `color-mix(in srgb, ${h.color} 18%, var(--surface))` }}
              >
                {h.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 truncate text-sm font-semibold text-ink">
                  <span className="truncate">{h.name}</span>
                  {h.archived_at && <Archive size={12} className="flex-none text-muted" aria-label="archived" />}
                </span>
                <span className="nums flex items-center gap-2.5 whitespace-nowrap text-[0.7rem] text-muted">
                  <span>
                    {h.total_count.toLocaleString()} {unitWord(h)}
                  </span>
                  <span className="flex items-center gap-0.5">
                    <Trophy size={11} />
                    {h.best_streak}
                    {h.period === 'week' ? 'w' : 'd'}
                  </span>
                  {h.current_streak > 0 && (
                    <span className="flex items-center gap-0.5">
                      <Flame size={11} />
                      {h.current_streak}
                      {h.period === 'week' ? 'w' : 'd'}
                    </span>
                  )}
                </span>
              </span>
              <span className="nums flex-none text-right">
                <span className="block text-sm font-semibold text-ink">{pct(h.rate_all)}</span>
                <span className="block text-[0.66rem] text-muted">all time</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function fmtDate(iso: string) {
  const d = new Date(iso + 'T00:00')
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}
function fmtMonth(iso: string) {
  const d = new Date(iso + 'T00:00')
  return `${MONTHS[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}`
}
