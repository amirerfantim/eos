// Full-screen habit detail: streak stats + a contribution heatmap you can tap
// to backfill past days. Slides up over the app.

import { AnimatePresence, motion } from 'framer-motion'
import {
  Archive,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  Flag,
  Flame,
  PauseCircle,
  Pencil,
  Play,
  RotateCcw,
  Trophy,
} from 'lucide-react'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ApiError } from '../../api/client'
import type { Habit } from '../../api/types'
import { addDays, dateOnly, isoDate, parseISO, startOfISOWeek, todayISO } from '../../lib/date'
import { listContainer, listItem, overlay } from '../../lib/motion'
import { useExitingPointerStyle, useFrozenWhileExiting } from '../../lib/presence'
import { useScrollLock } from '../../lib/scrollLock'
import { isWaitingForConnection, requireOnline } from '../../lib/offline'
import { useDialogFocus } from '../../lib/a11y'
import { Heatmap } from '../completions/Heatmap'
import { metPeriods } from '../completions/progress'
import { BadgeRow } from '../milestones/BadgeRow'
import { NotesPanel } from '../notes/NotesPanel'
import { useNotes } from '../notes/queries'
import { useCompletions, useSetDayCount } from '../completions/queries'
import { challengeOn, leftLabel } from './challenge'
import { ChallengeActions } from './ChallengeActions'
import { formatGoal } from './constants'
import { isSkipped } from './skip'
import { usePauseHabit, useUpdateHabit } from './queries'

interface Props {
  habit: Habit | null
  onClose: () => void
  onEdit: (habit: Habit) => void
  onArchive: (habit: Habit) => void
  onRestore: (habit: Habit) => void
  /** A finished challenge: go on as a normal habit. */
  onKeepGoing: (habit: Habit) => void
}

export function HabitDetailView({ habit, onClose, onEdit, onArchive, onRestore, onKeepGoing }: Props) {
  useScrollLock(Boolean(habit))
  useEffect(() => {
    if (!habit) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [habit, onClose])

  return createPortal(
    <AnimatePresence>{habit && <Sheet key={habit.id} habit={habit} onClose={onClose} onEdit={onEdit} onArchive={onArchive} onRestore={onRestore} onKeepGoing={onKeepGoing} />}</AnimatePresence>,
    document.body,
  )
}

function Sheet({ habit, onClose, onEdit, onArchive, onRestore, onKeepGoing }: { habit: Habit } & Omit<Props, 'habit'>) {
  // Archived habits are a read-only record: view the history, restore to edit.
  const archived = Boolean(habit.archived_at)
  const exiting = useExitingPointerStyle()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  const today = new Date()
  // A year of history, starting on a Monday so whole ISO weeks are loaded
  // (weekly goals sum Mon–Sun).
  const earliest = startOfISOWeek(addDays(today, -364))
  const from = isoDate(earliest)
  const to = todayISO()

  const history = useCompletions(habit.id, from, to)
  const days = useFrozenWhileExiting(history.data ?? [])
  // Offline with no saved history: the heatmap would look blank, and an edit
  // sets an exact count — it could overwrite a real one nobody can see. So it's
  // read-only until the history loads.
  const notSaved = isWaitingForConnection(history)
  const { data: notes = [] } = useNotes(habit.id)
  const noted = useMemo(() => new Set(notes.map((n) => n.date)), [notes])
  // The heatmap's "Note" button → open the notes composer on that day.
  const [noteDay, setNoteDay] = useState<{ date: string; nonce: number } | null>(null)
  const setDayCount = useSetDayCount(habit.id, from, to)

  // Count *met* periods (days for a daily goal, weeks for a weekly one), the
  // same rule the backend uses for streaks — a 1-of-5 day isn't "done".
  const weekly = habit.period === 'week'
  const total = metPeriods(days, habit.target, habit.period, '', habit.days, habit.pauses)
  const thisMonth = metPeriods(days, habit.target, habit.period, to.slice(0, 7), habit.days, habit.pauses)
  const periodUnit = (n: number) => (weekly ? (n === 1 ? 'week' : 'weeks') : n === 1 ? 'day' : 'days')

  return (
    <motion.div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={habit.name}
      className="fixed inset-0 z-[80] flex justify-center overflow-y-auto overscroll-contain outline-none"
      style={exiting}
      variants={overlay}
      initial="hidden"
      animate="show"
      exit="exit"
    >
      <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }} onClick={onClose} />

      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="relative z-10 my-6 h-fit w-full max-w-md rounded-[28px] border p-6"
        style={{ background: 'var(--surface)', borderColor: 'var(--line)', boxShadow: 'var(--shadow)' }}
      >
        {/* header */}
        <div className="flex items-center gap-3">
          <button
            aria-label="Back"
            onClick={onClose}
            className="grid h-9 w-9 flex-none place-items-center rounded-full text-muted hover:bg-line/60"
          >
            <ChevronLeft size={20} />
          </button>
          <div
            className="grid h-11 w-11 flex-none place-items-center rounded-[13px] text-xl"
            style={{
              background: `color-mix(in srgb, ${habit.color} 20%, var(--surface))`,
              boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${habit.color} 32%, transparent)`,
            }}
          >
            {habit.icon}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-xl tracking-tight">{habit.name}</div>
            {/* wraps rather than truncating — the schedule is the useful part */}
            <div className="nums text-[0.72rem] leading-snug text-muted">
              {formatGoal(habit.target, habit.period, habit.unit, habit.days)}
            </div>
          </div>
          {archived ? (
            <motion.button
              aria-label="Restore habit"
              whileTap={{ scale: 0.94 }}
              onClick={() => onRestore(habit)}
              className="flex h-9 flex-none items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold"
              style={{ background: 'color-mix(in srgb, #34d399 18%, var(--surface))', color: '#34d399' }}
            >
              <RotateCcw size={15} />
              Restore
            </motion.button>
          ) : (
            <>
              <button
                aria-label="Edit habit"
                onClick={() => onEdit(habit)}
                className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-line/60"
              >
                <Pencil size={17} />
              </button>
              <button
                aria-label="Archive habit"
                onClick={() => onArchive(habit)}
                className="grid h-9 w-9 place-items-center rounded-full hover:bg-line/60"
                style={{ color: '#f59e0b' }}
              >
                <Archive size={17} />
              </button>
            </>
          )}
        </div>

        {archived && (
          <div
            className="mt-4 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-[0.78rem]"
            style={{ background: 'color-mix(in srgb, #f59e0b 12%, var(--surface-2))', color: 'var(--ink-muted)' }}
          >
            <Archive size={14} style={{ color: '#f59e0b' }} />
            <span>
              Archived {parseISO(dateOnly(habit.archived_at!)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · history kept, read-only
            </span>
          </div>
        )}

        {habit.challenge && (
          <ChallengePanel habit={habit} archived={archived} onKeep={() => onKeepGoing(habit)} onFinish={() => onArchive(habit)} />
        )}

        {/* stats */}
        <motion.div variants={listContainer} initial="hidden" animate="show" className="mt-6 grid grid-cols-2 gap-3">
          <Stat icon={<Flame size={16} style={{ color: habit.color }} />} label="Current streak" value={`${habit.current_streak}`} unit={periodUnit(habit.current_streak)} />
          <Stat icon={<Trophy size={16} style={{ color: habit.color }} />} label="Best streak" value={`${habit.best_streak}`} unit={periodUnit(habit.best_streak)} />
          <Stat icon={<CheckCircle2 size={16} style={{ color: habit.color }} />} label={weekly ? 'Weeks met' : 'Days met'} value={notSaved ? '–' : `${total}`} unit={notSaved ? '' : periodUnit(total)} />
          <Stat icon={<CalendarDays size={16} style={{ color: habit.color }} />} label="This month" value={notSaved ? '–' : `${thisMonth}`} unit={notSaved ? '' : periodUnit(thisMonth)} />
        </motion.div>

        <div className="mt-3">
          <BadgeRow habit={habit} />
        </div>

        {/* start date — tap to fix an accidental early/late start */}
        <div className="mt-3">
          <StartDateField habit={habit} readOnly={archived} />
        </div>
        {!archived && challengeOn(habit, to)?.state !== 'over' && (
          <div className="mt-3">
            <PauseField habit={habit} />
          </div>
        )}

        {/* heatmap */}
        <div className="mt-7">
          <div className="nums mb-3 text-[0.66rem] uppercase tracking-[0.16em] text-muted">Activity</div>
          <Heatmap
            days={days}
            today={today}
            target={habit.target}
            period={habit.period}
            unit={habit.unit}
            schedule={habit.period === 'day' ? habit.days : undefined}
            pauses={habit.pauses}
            color={habit.color}
            earliest={earliest}
            readOnly={archived || notSaved}
            noted={noted}
            onNote={archived ? undefined : (date) => setNoteDay({ date, nonce: Date.now() })}
            onSet={(date, count) => setDayCount.mutate({ habitId: habit.id, date, count: Math.max(0, count) })}
          />
          {notSaved && (
            <p className="mt-2 text-[0.8rem] text-muted">You’re offline. This habit’s history loads when you’re back online.</p>
          )}
        </div>

        {/* notes */}
        <div className="mt-7">
          <NotesPanel habitId={habit.id} color={habit.color} readOnly={archived} requestDay={noteDay} />
        </div>
      </motion.div>
    </motion.div>
  )
}

/** The challenge: how far along, how many days done — and, once it's over, the
 *  result with what to do next. Archived: the result only. */
function ChallengePanel({ habit: h, archived, onKeep, onFinish }: { habit: Habit; archived: boolean; onKeep: () => void; onFinish: () => void }) {
  const c = h.challenge!
  const now = challengeOn(h, todayISO())
  if (!now) return null
  const over = archived || now.state === 'over'
  const share = over ? (c.due ? c.met / c.due : 0) : now.state === 'running' ? now.day / now.total : 0
  return (
    <section aria-label="Challenge" className="mt-5 rounded-2xl border p-4" style={{ background: 'var(--surface-2)', borderColor: `color-mix(in srgb, ${h.color} 35%, var(--line))` }}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Flag size={15} style={{ color: h.color }} aria-hidden />
          {over ? 'Challenge over' : now.state === 'running' && `Day ${now.day} of ${now.total}`}
        </h3>
        <span className="nums text-[0.72rem] text-muted">
          {now.state === 'running' && !over ? leftLabel(now.left) : `${fmtDay(c.start)} – ${fmtDay(c.end)}`}
        </span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full" style={{ background: 'var(--line)' }}>
        <motion.div
          className="h-full rounded-full"
          style={{ background: h.color }}
          initial={{ width: 0 }}
          animate={{ width: `${share * 100}%` }}
          transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1], delay: 0.15 }}
        />
      </div>
      <p className="nums mt-2 text-[0.75rem] text-muted">
        {c.met} of {c.due} {c.due === 1 ? 'day' : 'days'} done{!over && ` · until ${fmtDay(c.end)}`}
      </p>
      {!archived && over && (
        <div className="mt-3">
          <ChallengeActions color={h.color} onKeep={onKeep} onFinish={onFinish} />
        </div>
      )}
    </section>
  )
}

/** The habit's start date, editable in place — a native date input sits
 *  invisibly over a custom pill, so tapping opens the phone's own date wheel
 *  while the visible design stays fully on-theme. */
function StartDateField({ habit, readOnly = false }: { habit: Habit; readOnly?: boolean }) {
  const update = useUpdateHabit()
  const value = dateOnly(habit.created_at)
  const today = todayISO()
  const days = Math.round((parseISO(today).getTime() - parseISO(value).getTime()) / 86_400_000)
  const relative = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value
    if (!next || next === value) return
    if (!requireOnline()) return
    update.mutate({ id: habit.id, data: { started_on: next } })
  }

  return (
    <div>
      <motion.label
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15, duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
        whileTap={readOnly ? undefined : { scale: 0.985 }}
        className="relative flex items-center gap-3 overflow-hidden rounded-2xl border p-4"
        style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
      >
        <span
          className="grid h-9 w-9 flex-none place-items-center rounded-full"
          style={{ background: `color-mix(in srgb, ${habit.color} 20%, var(--surface))`, color: habit.color }}
        >
          <CalendarClock size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.72rem] text-muted">Started</span>
          <span className="nums block truncate text-sm font-semibold text-ink">
            {parseISO(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
          </span>
          <span className="block truncate text-[0.72rem] text-muted">{relative}</span>
        </span>
        {!readOnly && (
          <span
            className="flex flex-none items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-ink"
            style={{ background: `color-mix(in srgb, ${habit.color} 16%, var(--surface))` }}
          >
            <Pencil size={13} style={{ color: habit.color }} />
            Change
          </span>
        )}
        {/* invisible native picker — full-bleed so the whole row is the tap target */}
        {!readOnly && <input
          type="date"
          value={value}
          max={today}
          onChange={handleChange}
          aria-label="Habit start date"
          className="absolute inset-0 cursor-pointer opacity-0"
        />}
      </motion.label>
      <AnimatePresence>
        {update.isError && (
          <motion.p
            initial={{ opacity: 0, y: -4, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -4, height: 0 }}
            className="mt-2 px-1 text-xs"
            style={{ color: '#fb7185' }}
          >
            {(update.error as ApiError | null)?.message ?? "Couldn't change the start date."}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}

const PAUSE_CHOICES = [
  { label: 'Just today', days: 1 },
  { label: '3 days', days: 3 },
  { label: '1 week', days: 7 },
  { label: '2 weeks', days: 14 },
  { label: '1 month', days: 30 },
]
const MAX_PAUSE_DAYS = 365

const fmtDay = (iso: string) => parseISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** Pause for a holiday or a sick week: pick how long (it ends by itself), or
 *  resume early. Paused days are like rest days — they don't count. */
function PauseField({ habit }: { habit: Habit }) {
  const mutation = usePauseHabit()
  const today = todayISO()
  // The pause covering *today* (the detail can be opened from a past day).
  const current = habit.pauses.find((p) => p.start <= today && today <= p.end)
  const skipped = !!current && isSkipped(habit, today)
  const [choosing, setChoosing] = useState(false)
  const pause = (until: string) => {
    if (!requireOnline()) return
    mutation.mutate({ id: habit.id, until }, { onSuccess: () => setChoosing(false) })
  }
  const resume = () => requireOnline() && mutation.mutate({ id: habit.id, until: null })
  // "3 days" = today and the next two.
  const untilFor = (days: number) => isoDate(addDays(parseISO(today), days - 1))
  const left = current ? Math.round((parseISO(current.end).getTime() - parseISO(today).getTime()) / 86_400_000) + 1 : 0
  const accent = { background: `color-mix(in srgb, ${habit.color} 16%, var(--surface))` }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.2, duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
      className="rounded-2xl border p-4"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
      role="group"
      aria-label="Pause"
    >
      <div className="flex items-center gap-3">
        <span
          className="grid h-9 w-9 flex-none place-items-center rounded-full"
          style={{ background: `color-mix(in srgb, ${habit.color} 20%, var(--surface))`, color: habit.color }}
        >
          <PauseCircle size={16} />
        </span>
        <span className="min-w-0 flex-1">
          {current ? (
            <>
              <span className="block text-[0.72rem] text-muted">{skipped ? 'Skipped' : 'Paused'}</span>
              <span className="nums block truncate text-sm font-semibold text-ink">
                {skipped ? 'just today' : `until ${fmtDay(current.end)}`}
              </span>
              <span className="nums block text-[0.72rem] leading-snug text-muted">
                {skipped ? 'Back tomorrow' : left === 1 ? 'Last day today' : `${left} days left`} · streak is safe
              </span>
            </>
          ) : (
            <>
              <span className="block text-sm font-semibold text-ink">Pause</span>
              <span className="block text-[0.72rem] leading-snug text-muted">Holiday or sick? Paused days don’t count.</span>
            </>
          )}
        </span>
        {current ? (
          <motion.button
            whileTap={{ scale: 0.95 }}
            onClick={resume}
            disabled={mutation.isPending}
            className="flex flex-none items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-ink disabled:opacity-50"
            style={accent}
          >
            <Play size={13} style={{ color: habit.color }} />
            {skipped ? 'Unskip' : 'Resume'}
          </motion.button>
        ) : (
          <motion.button
            whileTap={{ scale: 0.95 }}
            onClick={() => setChoosing((c) => !c)}
            aria-expanded={choosing}
            className="flex flex-none items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-ink"
            style={accent}
          >
            {choosing ? 'Cancel' : 'Pause'}
          </motion.button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {choosing && !current && (
          <motion.div
            key="choices"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="pt-3 text-[0.72rem] text-muted">Pause for…</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {/* a weekly goal has no single day to skip */}
              {PAUSE_CHOICES.filter((c) => c.days > 1 || habit.period === 'day').map((c) => (
                <motion.button
                  key={c.days}
                  whileTap={{ scale: 0.95 }}
                  disabled={mutation.isPending}
                  onClick={() => pause(untilFor(c.days))}
                  title={`Until ${fmtDay(untilFor(c.days))}`}
                  className="nums rounded-full border px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-line/40 disabled:opacity-50"
                  style={{ borderColor: 'var(--line)' }}
                >
                  {c.label}
                </motion.button>
              ))}
              <label
                className="relative flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-line/40"
                style={{ borderColor: 'var(--line)' }}
              >
                <CalendarDays size={13} style={{ color: habit.color }} />
                Until a date…
                {/* native picker over the chip: the phone's own date wheel */}
                <input
                  type="date"
                  min={today}
                  max={untilFor(MAX_PAUSE_DAYS)}
                  onChange={(e) => e.target.value && pause(e.target.value)}
                  aria-label="Pause until"
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
              </label>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {mutation.isError && (
        <p role="alert" className="mt-2 text-xs" style={{ color: '#fb7185' }}>
          {(mutation.error as ApiError | null)?.message ?? 'Couldn’t change the pause.'}
        </p>
      )}
    </motion.div>
  )
}

function Stat({ icon, label, value, unit }: { icon: React.ReactNode; label: string; value: string; unit: string }) {
  return (
    <motion.div
      variants={listItem}
      className="rounded-2xl border p-4"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
    >
      <div className="flex items-center gap-2 text-muted">
        {icon}
        <span className="text-[0.72rem]">{label}</span>
      </div>
      <div className="nums mt-1.5 flex items-baseline gap-1">
        <span className="text-2xl font-semibold text-ink">{value}</span>
        <span className="text-[0.72rem] text-muted">{unit}</span>
      </div>
    </motion.div>
  )
}
