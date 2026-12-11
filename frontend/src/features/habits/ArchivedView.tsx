// The archive: habits taken off the list, with their history kept. Restore puts
// one back (at the end of the list); Delete removes it and its history forever
// — the only place permanent delete lives, behind a second tap to confirm.

import { AnimatePresence, motion } from 'framer-motion'
import { Archive, ChevronLeft, RotateCcw, Trash2, Trophy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Habit } from '../../api/types'
import { dateOnly, parseISO } from '../../lib/date'
import { listContainer, listItem, overlay } from '../../lib/motion'
import { useExitingPointerStyle, useFrozenWhileExiting } from '../../lib/presence'
import { useScrollLock } from '../../lib/scrollLock'
import { requireOnline } from '../../lib/offline'
import { useDialogFocus } from '../../lib/a11y'
import { useDeleteHabit } from './queries'

interface Props {
  open: boolean
  habits: Habit[]
  onClose: () => void
  onRestore: (habit: Habit) => void
  onOpen: (habit: Habit) => void
}

export function ArchivedView({ open, habits, onClose, onRestore, onOpen }: Props) {
  useScrollLock(open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && <ArchiveSheet key="archive" habits={habits} onClose={onClose} onRestore={onRestore} onOpen={onOpen} />}
    </AnimatePresence>,
    document.body,
  )
}

function ArchiveSheet({ habits: live, onClose, onRestore, onOpen }: Omit<Props, 'open'>) {
  // Frozen while closing, and click-through (see lib/presence).
  const habits = useFrozenWhileExiting(live)
  const exiting = useExitingPointerStyle()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  return (
    <motion.div
      ref={dialogRef}
      aria-modal="true"
      className="fixed inset-0 z-[70] flex justify-center overflow-y-auto overscroll-contain outline-none"
      variants={overlay}
      initial="hidden"
      animate="show"
      exit="exit"
      role="dialog"
      aria-label="Archived habits"
      style={exiting}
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
        <div className="flex items-center gap-3">
          <button
            aria-label="Back"
            onClick={onClose}
            className="grid h-9 w-9 flex-none place-items-center rounded-full text-muted hover:bg-line/60"
          >
            <ChevronLeft size={20} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="font-display text-xl tracking-tight">Archived</div>
            <div className="text-[0.75rem] text-muted">History is kept. Past days still count them.</div>
          </div>
        </div>

        {habits.length === 0 ? (
          <div className="mt-8 flex flex-col items-center gap-2 py-6 text-center text-sm text-muted">
            <Archive size={22} />
            Nothing archived.
          </div>
        ) : (
          <motion.ul variants={listContainer} initial="hidden" animate="show" className="mt-6 flex flex-col gap-2.5">
            <AnimatePresence initial={false}>
              {habits.map((h) => (
                <Row key={h.id} habit={h} onRestore={onRestore} onOpen={onOpen} />
              ))}
            </AnimatePresence>
          </motion.ul>
        )}
      </motion.div>
    </motion.div>
  )
}

function Row({ habit, onRestore, onOpen }: { habit: Habit; onRestore: (h: Habit) => void; onOpen: (h: Habit) => void }) {
  const remove = useDeleteHabit()
  // Two-step delete: first tap arms it for a few seconds, second tap deletes.
  const [armed, setArmed] = useState(false)
  const timer = useRef<number | null>(null)
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current)
  }, [])
  const onDelete = () => {
    if (!requireOnline()) return
    if (armed) {
      if (timer.current !== null) clearTimeout(timer.current)
      remove.mutate(habit.id)
      return
    }
    setArmed(true)
    timer.current = window.setTimeout(() => setArmed(false), 3500)
  }

  const archivedOn = habit.archived_at
    ? parseISO(dateOnly(habit.archived_at)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : ''
  const unit = habit.period === 'week' ? 'w' : 'd'

  return (
    <motion.li
      layout
      variants={listItem}
      exit={{ opacity: 0, x: -24, transition: { duration: 0.2 } }}
      className="flex items-center gap-3 rounded-2xl border p-3"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
    >
      <button
        onClick={() => onOpen(habit)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span
          className="grid h-10 w-10 flex-none place-items-center rounded-[12px] text-lg"
          style={{
            background: `color-mix(in srgb, ${habit.color} 16%, var(--surface))`,
            boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${habit.color} 28%, transparent)`,
          }}
        >
          {habit.icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{habit.name}</span>
          <span className="nums flex items-center gap-2 overflow-hidden whitespace-nowrap text-[0.72rem] text-muted">
            <span>Archived {archivedOn}</span>
            <span className="flex items-center gap-0.5">
              <Trophy size={11} />
              best {habit.best_streak}
              {unit}
            </span>
          </span>
        </span>
        {/* the visible text is the name; this says what the button does */}
        <span className="sr-only">, open history</span>
      </button>

      <AnimatePresence mode="popLayout" initial={false}>
        {!armed && (
          <motion.button
            key="restore"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            whileTap={{ scale: 0.9 }}
            aria-label={`Restore ${habit.name}`}
            title="Restore"
            onClick={() => onRestore(habit)}
            className="grid h-9 w-9 flex-none place-items-center rounded-full"
            style={{ background: 'color-mix(in srgb, #34d399 16%, var(--surface))', color: '#34d399' }}
          >
            <RotateCcw size={16} />
          </motion.button>
        )}
      </AnimatePresence>
      <motion.button
        layout
        whileTap={{ scale: 0.92 }}
        aria-label={armed ? `Confirm: delete ${habit.name} forever` : `Delete ${habit.name}`}
        title={armed ? 'Tap again to delete forever' : 'Delete'}
        onClick={onDelete}
        className="flex h-9 flex-none items-center justify-center gap-1.5 overflow-hidden rounded-full text-xs font-semibold"
        style={{
          minWidth: 36,
          padding: armed ? '0 12px' : 0,
          background: armed ? '#fb7185' : 'color-mix(in srgb, #fb7185 14%, var(--surface))',
          color: armed ? '#fff' : '#fb7185',
        }}
      >
        <Trash2 size={15} />
        {armed && <span className="whitespace-nowrap">Delete forever?</span>}
      </motion.button>
    </motion.li>
  )
}
