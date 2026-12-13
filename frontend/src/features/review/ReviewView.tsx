// Weekly review: one finished week on one small page — how it went, what went
// well, what needs care, the best streak and the week's notes. The numbers
// come from GET /review/week and match the Statistics screen.

import { AnimatePresence, motion } from 'framer-motion'
import { ChevronLeft, ChevronRight, Flame, NotebookPen, TrendingDown, TrendingUp, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ReviewHabit, WeekReview } from '../../api/types'
import { addDays, isoDate, parseISO } from '../../lib/date'
import { useDialogFocus } from '../../lib/a11y'
import { listContainer, listItem, overlay } from '../../lib/motion'
import { isWaitingForConnection } from '../../lib/offline'
import { useExitingPointerStyle, useFrozenWhileExiting } from '../../lib/presence'
import { useScrollLock } from '../../lib/scrollLock'
import { RateBars } from '../stats/charts'
import { pct } from '../stats/format'
import { useWeekReview } from './queries'
import { group, headline, summary, topStreak } from './week'

const fmt = (iso: string) => parseISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const weekday = (iso: string, style: 'short' | 'long') => parseISO(iso).toLocaleDateString(undefined, { weekday: style })
const shift = (iso: string, days: number) => isoDate(addDays(parseISO(iso), days))

interface Props {
  open: boolean
  onClose: () => void
}

export function ReviewView({ open, onClose }: Props) {
  useScrollLock(open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>{open && <Sheet key="review" onClose={onClose} />}</AnimatePresence>,
    document.body,
  )
}

function Sheet({ onClose }: { onClose: () => void }) {
  const [start, setStart] = useState<string>() // undefined = the last finished week
  const query = useWeekReview(start)
  const { data, isLoading, isError, fetchStatus } = useFrozenWhileExiting(query)
  const exiting = useExitingPointerStyle()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)

  // The limits stay known while another week loads.
  const [range, setRange] = useState<{ earliest: string; latest: string }>()
  if (data && (data.earliest !== range?.earliest || data.latest !== range?.latest)) {
    setRange({ earliest: data.earliest, latest: data.latest })
  }
  const shown = start ?? data?.start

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
      aria-label="Week in review"
      style={exiting}
    >
      <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={onClose} />
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="relative z-10 my-6 h-fit min-h-[28rem] w-full max-w-md rounded-[28px] border p-5 sm:p-6"
        style={{ background: 'var(--surface)', borderColor: 'var(--line)', boxShadow: 'var(--shadow)' }}
      >
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl tracking-tight">Week in review</h2>
            <p className="nums mt-0.5 text-[0.78rem] text-muted" aria-live="polite">
              {shown ? `${fmt(shown)} – ${fmt(shift(shown, 6))}` : ' '}
            </p>
          </div>
          <RoundBtn label="Week before" disabled={!shown || !range || shown <= range.earliest} onClick={() => setStart(shift(shown!, -7))}>
            <ChevronLeft size={18} />
          </RoundBtn>
          <RoundBtn label="Week after" disabled={!shown || !range || shown >= range.latest} onClick={() => setStart(shift(shown!, 7))}>
            <ChevronRight size={18} />
          </RoundBtn>
          <RoundBtn label="Close" onClick={onClose}>
            <X size={18} />
          </RoundBtn>
        </div>

        {isLoading && <div className="mt-6 h-64 animate-pulse rounded-2xl" style={{ background: 'var(--surface-2)' }} />}
        {isError && <p className="mt-10 text-center text-sm text-muted">Couldn’t load this week.</p>}
        {isWaitingForConnection({ data, fetchStatus }) && (
          <p className="mt-10 text-center text-sm text-muted">You’re offline. This week loads when you’re back online.</p>
        )}
        {data && <Body key={data.start} data={data} />}
      </motion.div>
    </motion.div>
  )
}

function Body({ data }: { data: WeekReview }) {
  if (data.habits.length === 0) {
    return <p className="mt-10 text-center text-sm text-muted">No habits were running this week.</p>
  }
  const { well, care, off } = group(data.habits)
  const streak = topStreak(data.habits)
  const delta = data.rate != null && data.previous_rate != null ? Math.round(data.rate * 100) - Math.round(data.previous_rate * 100) : null
  const best = data.days.reduce<number>((b, d, i) => ((d.rate ?? 0) > (b < 0 ? 0 : data.days[b].rate!) ? i : b), -1)
  const byId = new Map(data.habits.map((h) => [h.id, h]))

  return (
    <motion.div variants={listContainer} initial="hidden" animate="show" className="mt-5 flex flex-col gap-3">
      <Section>
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="font-display text-2xl leading-tight tracking-tight text-balance">{headline(data.rate)}</div>
            {delta != null && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[0.78rem] text-muted">
                {delta > 0 && <TrendingUp size={14} aria-hidden />}
                {delta < 0 && <TrendingDown size={14} aria-hidden />}
                {delta === 0 ? 'Same as the week before' : `${Math.abs(delta)} points ${delta > 0 ? 'up on' : 'down from'} the week before`}
              </div>
            )}
          </div>
          {data.rate != null && <div className="nums flex-none text-4xl font-semibold leading-none text-ink">{pct(data.rate)}</div>}
        </div>
        {data.rate != null && (
          // room for the bars' tooltip above the plot
          <div className="mt-10">
            <RateBars
              data={data.days.map((d) => ({ key: d.date, tick: weekday(d.date, 'short'), label: weekday(d.date, 'long'), rate: d.rate }))}
              color="var(--accent)"
              height={120}
              emphasis={best >= 0 ? best : undefined}
              caption="Completion rate on each day of the week"
            />
          </div>
        )}
      </Section>

      {streak && (
        <Section>
          <div className="flex items-center gap-3">
            <span
              className="grid h-10 w-10 flex-none place-items-center rounded-full"
              style={{ background: `color-mix(in srgb, ${streak.color} 20%, var(--surface))`, color: streak.color }}
            >
              <Flame size={18} />
            </span>
            <div className="min-w-0">
              <h3 className="text-[0.72rem] text-muted">Best streak</h3>
              <div className="truncate text-sm font-semibold text-ink">
                {streak.name} · {streak.streak} {streak.period === 'week' ? 'weeks' : 'days'} in a row
              </div>
            </div>
          </div>
        </Section>
      )}

      <HabitList title="Went well" habits={well} />
      <HabitList title="Needs some care" habits={care} />
      <HabitList title="Off this week" habits={off} />

      {data.notes.length > 0 && (
        <Section>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
            <NotebookPen size={14} className="text-muted" aria-hidden /> Your notes
          </h3>
          <ul className="flex flex-col gap-3">
            {data.notes.map((n) => {
              const h = byId.get(n.habit_id)!
              return (
                <li key={`${n.habit_id}-${n.date}`}>
                  <div className="truncate text-[0.72rem] text-muted">
                    {weekday(n.date, 'short')} · {h.icon} {h.name}
                  </div>
                  <div className="mt-0.5 whitespace-pre-wrap break-words text-sm text-ink">{n.text}</div>
                </li>
              )
            })}
          </ul>
        </Section>
      )}
    </motion.div>
  )
}

function HabitList({ title, habits }: { title: string; habits: ReviewHabit[] }) {
  if (habits.length === 0) return null
  return (
    <Section>
      <h3 className="mb-3 text-sm font-semibold text-ink">{title}</h3>
      <ul aria-label={title} className="flex flex-col gap-3.5">
        {habits.map((h) => (
          <li key={h.id} className="flex items-start gap-3">
            <span
              aria-hidden
              className="grid h-9 w-9 flex-none place-items-center rounded-[11px] text-base"
              style={{ background: `color-mix(in srgb, ${h.color} 20%, var(--surface))` }}
            >
              {h.icon}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{h.name}</span>
                <WeekDots habit={h} />
              </div>
              <div className="mt-0.5 text-[0.75rem] leading-snug text-muted">{summary(h)}</div>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  )
}

/** Mon..Sun as seven dots: full = met, half-tone = some progress, ring = missed,
 *  tiny = wasn't due. Decorative: the line below says the same in words. */
function WeekDots({ habit: h }: { habit: ReviewHabit }) {
  return (
    <span aria-hidden className="flex flex-none items-center gap-1">
      {h.days.map((d) => {
        const some = d.count > 0
        const met = h.period === 'week' ? some : d.count >= h.target
        // A weekly goal is free to skip any day, so an empty one isn't a miss.
        const quiet = !some && (!d.due || h.period === 'week')
        return (
          <span key={d.date} className="grid h-2.5 w-2.5 place-items-center">
            <span
              className="rounded-full"
              style={
                quiet
                  ? { width: 4, height: 4, background: 'var(--line)' }
                  : {
                      width: 10,
                      height: 10,
                      background: met ? h.color : some ? `color-mix(in srgb, ${h.color} 45%, var(--surface-2))` : 'transparent',
                      boxShadow: some ? undefined : 'inset 0 0 0 1.5px var(--ink-muted)',
                    }
              }
            />
          </span>
        )
      })}
    </span>
  )
}

function Section({ children }: { children: React.ReactNode }) {
  return (
    <motion.section variants={listItem} className="rounded-2xl border p-4" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}>
      {children}
    </motion.section>
  )
}

function RoundBtn({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid h-9 w-9 flex-none place-items-center rounded-full text-muted transition-opacity hover:bg-line/60 disabled:opacity-30"
    >
      {children}
    </button>
  )
}
