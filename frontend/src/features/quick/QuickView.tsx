// Quick check-in: a small, fast screen with only today's habits as big tiles.
// Opened from the installed app icon's shortcut (long-press → "Quick
// check-in"), or any link to `/?quick`. A tap adds one (a yes/no habit
// toggles); "−" takes one back. Works offline like the main screen.

import { motion } from 'framer-motion'
import { Check, Coffee, Maximize2, Minus, PauseCircle } from 'lucide-react'
import type { Habit } from '../../api/types'
import { longDate, todayISO } from '../../lib/date'
import { isWaitingForConnection } from '../../lib/offline'
import { ProgressRing } from '../completions/ProgressRing'
import { dayProgress } from '../dashboard/dayProgress'
import { challengeOn } from '../habits/challenge'
import { useHabits, useSetCount } from '../habits/queries'
import { isSkipped } from '../habits/skip'
import { Celebration } from '../milestones/Celebration'
import { useCelebration } from '../milestones/useCelebration'

export const QUICK_PARAM = 'quick'

export function QuickView({ onOpenApp }: { onOpenApp: () => void }) {
  const today = todayISO()
  const { data, isLoading, isError, fetchStatus } = useHabits(today)
  const habits = data ?? []
  const notSaved = isWaitingForConnection({ data, fetchStatus })
  const { preview, commit } = useSetCount(today)
  const celebration = useCelebration()
  // A challenge that's over has nothing to check in; the full app asks what's next.
  const ordered = habits.filter((h) => challengeOn(h, today)?.state !== 'over').sort((a, b) => a.order - b.order)
  const { counted, done, progress } = dayProgress(ordered, today)

  const set = (h: Habit, count: number) => {
    const next = Math.min(h.target, Math.max(0, count))
    if (next === h.count_today) return
    navigator.vibrate?.(8)
    preview(h.id, next)
    celebration.check(h, next)
    commit.mutate({ habitId: h.id, date: today, count: next })
  }

  return (
    <main className="mx-auto min-h-full w-full max-w-md px-5 pb-16 pt-8">
      <header className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-3xl leading-tight tracking-tight">Check in</h1>
          <p className="nums mt-1 text-sm text-muted">
            {longDate()} · {done} of {counted.length} lit
          </p>
        </div>
        {counted.length > 0 && <ProgressRing value={progress} size={60} />}
      </header>

      {isError && <p className="mt-10 text-center text-sm text-muted">Couldn’t reach the server.</p>}
      {notSaved && (
        <p className="mt-10 text-center text-sm text-muted">You’re offline. Today’s habits load when you’re back online.</p>
      )}
      {!isLoading && !isError && !notSaved && ordered.length === 0 && (
        <p className="mt-10 text-center text-sm text-muted">{habits.length > 0 ? 'Nothing to check in today.' : 'No habits yet. Add one in the full app.'}</p>
      )}

      <ul aria-label="Today’s habits" className="mt-7 grid grid-cols-2 gap-3">
        {ordered.map((h) => (
          <Tile key={h.id} habit={h} onSet={(c) => set(h, c)} />
        ))}
      </ul>

      <button
        onClick={onOpenApp}
        className="mx-auto mt-8 flex items-center gap-2 rounded-full px-4 py-2 text-sm text-muted transition-colors hover:bg-line/60"
      >
        <Maximize2 size={14} />
        Open full app
      </button>
      <Celebration party={celebration.party} onClose={celebration.close} />
    </main>
  )
}

function Tile({ habit: h, onSet }: { habit: Habit; onSet: (count: number) => void }) {
  const binary = h.target === 1
  const off = h.paused_today || !h.scheduled_today
  const fill = Math.min(1, h.count_today / Math.max(1, h.target))
  // Spoken after the visible text (the button's name starts with what's shown).
  const hint = binary ? (h.done_today ? 'Tap to undo' : 'Tap to mark done') : 'Tap to add one'
  const tap = () => onSet(binary && h.done_today ? 0 : h.count_today + 1)

  return (
    <li className="relative" data-habit={h.name}>
      <motion.button
        type="button"
        whileTap={{ scale: 0.95 }}
        onClick={tap}
        disabled={!binary && h.done_today}
        className="relative flex aspect-square w-full flex-col justify-between overflow-hidden rounded-[24px] border p-4 text-left"
        style={{
          borderColor: h.done_today ? `color-mix(in srgb, ${h.color} 55%, var(--line))` : 'var(--line)',
          // Rest / paused: a dashed edge says "off today" (no fading, so the
          // text keeps its contrast).
          borderStyle: off && !h.done_today ? 'dashed' : 'solid',
          background: 'var(--surface)',
          boxShadow: h.done_today ? `0 10px 30px -14px ${h.color}` : 'none',
        }}
      >
        {/* progress fill rises from the bottom */}
        <motion.span
          aria-hidden
          className="absolute inset-x-0 bottom-0"
          initial={false}
          animate={{ height: `${fill * 100}%` }}
          transition={{ type: 'spring', stiffness: 220, damping: 28 }}
          style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${h.color} 26%, transparent), color-mix(in srgb, ${h.color} 40%, transparent))` }}
        />
        <span className="relative flex items-start justify-between">
          <span aria-hidden className="text-[2rem] leading-none">{h.icon}</span>
          {h.done_today && (
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 500, damping: 22 }}
              className="grid h-7 w-7 place-items-center rounded-full"
              style={{ background: h.color, color: '#0b0b0d' }}
            >
              <Check size={16} strokeWidth={3} aria-hidden />
            </motion.span>
          )}
        </span>
        {/* room on the right for the "−" button */}
        <span className={`relative min-w-0 ${!binary && h.count_today > 0 ? 'pr-10' : ''}`} style={{ textShadow: 'var(--text-halo)' }}>
          <span className="block truncate font-semibold tracking-tight text-ink">{h.name}</span>
          <span className="nums flex min-w-0 items-center gap-1 truncate text-[0.78rem] text-muted">
            {h.paused_today ? (
              <>
                <PauseCircle size={12} /> {isSkipped(h, todayISO()) ? 'skipped' : 'paused'}
              </>
            ) : !h.scheduled_today ? (
              <>
                <Coffee size={12} /> rest day
              </>
            ) : binary ? (
              h.done_today ? 'done' : 'not done'
            ) : (
              `${h.count_today}/${h.target}${h.unit ? ` ${h.unit}` : ''}`
            )}
            <span className="sr-only">. {hint}</span>
          </span>
        </span>
      </motion.button>
      {!binary && h.count_today > 0 && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          onClick={() => onSet(h.count_today - 1)}
          aria-label="One less"
          className="absolute bottom-3 right-3 grid h-9 w-9 place-items-center rounded-full border text-ink"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
        >
          <Minus size={16} />
        </motion.button>
      )}
    </li>
  )
}
