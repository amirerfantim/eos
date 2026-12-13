// The Today screen: greeting, day-progress ring, the habit list, and the add
// button. Owns the create/edit sheet and per-habit completion bursts.

import { AnimatePresence, Reorder, motion } from 'framer-motion'
import { Archive, BarChart3, CalendarCheck, ChevronRight, CornerUpLeft, HardDriveDownload, Plus, RotateCcw, UserRound } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Habit, HabitCreate } from '../../api/types'
import { ThemeToggle } from '../../components/ThemeToggle'
import { greeting, longDate, parseISO, todayISO } from '../../lib/date'
import { listContainer } from '../../lib/motion'
import { ProgressRing } from '../completions/ProgressRing'
import { AddHabitModal } from '../habits/AddHabitModal'
import { DateStrip } from './DateStrip'
import { dayProgress } from './dayProgress'
import { isWaitingForConnection, requireOnline } from '../../lib/offline'
import { EmptyState } from '../habits/EmptyState'
import { HabitCard } from '../habits/HabitCard'
import { ArchivedView } from '../habits/ArchivedView'
import { StatsView } from '../stats/StatsView'
import { ReviewCard } from '../review/ReviewCard'
import { ReviewView } from '../review/ReviewView'
import { BackupView } from '../backup/BackupView'
import { AccountView } from '../auth/AccountView'
import { HabitDetailView } from '../habits/HabitDetailView'
import { Celebration } from '../milestones/Celebration'
import { MoodRow } from '../mood/MoodRow'
import { useCelebration } from '../milestones/useCelebration'
import {
  useArchiveHabit,
  useArchivedHabits,
  useCreateHabit,
  useHabits,
  usePauseHabit,
  useReorderHabits,
  useRestoreHabit,
  useSetCount,
  useUpdateHabit,
} from '../habits/queries'

export function TodayView() {
  // The day currently being viewed/edited. Defaults to today; the date strip
  // moves it into the past. Everything below reckons against this day.
  const [selectedDate, setSelectedDate] = useState(todayISO())
  const isToday = selectedDate === todayISO()

  const { data: habits, isLoading, isError, fetchStatus } = useHabits(selectedDate)
  const notSaved = isWaitingForConnection({ data: habits, fetchStatus })
  const create = useCreateHabit()
  const update = useUpdateHabit()
  const archive = useArchiveHabit()
  const restoreHabit = useRestoreHabit()
  const pauseHabit = usePauseHabit()
  const { data: archived = [] } = useArchivedHabits()
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [backupOpen, setBackupOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const { preview, commit } = useSetCount(selectedDate)
  const reorder = useReorderHabits()

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Habit | null>(null)
  const [detail, setDetail] = useState<Habit | null>(null)
  const [bursts, setBursts] = useState<Record<string, number>>({})
  const celebration = useCelebration()

  // Archive is instant (and reversible): the card leaves at once and a toast
  // offers Undo, which restores it *in its old slot* (a plain restore from the
  // archive appends to the end instead).
  const [archivedToast, setArchivedToast] = useState<Habit | null>(null)
  const orderBeforeArchive = useRef<string[]>([])
  const toastTimer = useRef<number | null>(null)

  const requestArchive = useCallback(
    (habit: Habit) => {
      if (!requireOnline()) return
      orderBeforeArchive.current = orderRef.current
      archive.mutate(habit.id)
      if (toastTimer.current !== null) clearTimeout(toastTimer.current)
      setArchivedToast(habit)
      toastTimer.current = window.setTimeout(() => {
        toastTimer.current = null
        setArchivedToast(null)
      }, 4500)
    },
    [archive],
  )

  const undoArchive = useCallback(() => {
    if (toastTimer.current !== null) clearTimeout(toastTimer.current)
    toastTimer.current = null
    setArchivedToast((h) => {
      if (h) {
        const order = orderBeforeArchive.current
        restoreHabit.mutate(h.id, {
          onSuccess: () => {
            if (!order.includes(h.id)) return
            setOrderIds(order) // the list's local order (see orderIds below)
            reorder.mutate(order)
          },
        })
      }
      return null
    })
  }, [restoreHabit, reorder])

  useEffect(() => () => {
    if (toastTimer.current !== null) clearTimeout(toastTimer.current)
  }, [])

  // Keep the open detail view in sync with fresh habit data (streaks update).
  // (An archived habit opened from the archive isn't in today's list.)
  const detailHabit = detail
    ? (habits?.find((h) => h.id === detail.id) ?? archived.find((h) => h.id === detail.id) ?? null)
    : null

  // Drag-reorder is driven by a local id list so a drag reads instantly. It
  // resets to the server order only when the *set* of habits changes (add /
  // delete) — a plain streak refetch keeps the user's in-progress order.
  const [orderIds, setOrderIds] = useState<string[]>([])
  useEffect(() => {
    if (!habits) return
    const serverIds = [...habits].sort((a, b) => a.order - b.order).map((h) => h.id)
    setOrderIds((prev) => {
      const sameSet =
        prev.length === serverIds.length && prev.every((id) => serverIds.includes(id))
      return sameSet ? prev : serverIds
    })
  }, [habits])

  const orderedHabits = useMemo(
    () =>
      orderIds
        .map((id) => habits?.find((h) => h.id === id))
        .filter((h): h is Habit => Boolean(h)),
    [orderIds, habits],
  )

  const total = orderedHabits.length
  // Only habits that had already started by the viewed day count toward its
  // ring/percentage — a habit still shows in the list (for backfill) before
  // that, it just doesn't drag the day's rate down.
  const { counted: startedHabits, done: doneCount, progress } = useMemo(
    () => dayProgress(orderedHabits, selectedDate),
    [orderedHabits, selectedDate],
  )
  const activeTotal = startedHabits.length

  // Persist on drop; a ref keeps the callback reading the latest order.
  const orderRef = useRef<string[]>([])
  orderRef.current = orderIds
  const commitOrder = () => {
    if (!requireOnline()) {
      // Can't save the new order offline — put the list back as saved.
      setOrderIds([...(habits ?? [])].sort((a, b) => a.order - b.order).map((h) => h.id))
      return
    }
    reorder.mutate(orderRef.current)
  }

  // Keyboard reorder (↑ / ↓ on a card's grip): move one place, save, and
  // announce the new position for screen readers.
  const [announce, setAnnounce] = useState('')
  const moveHabit = (id: string, dir: -1 | 1) => {
    if (!requireOnline()) return
    const ids = orderRef.current
    const from = ids.indexOf(id)
    const to = from + dir
    if (from < 0 || to < 0 || to >= ids.length) return
    const next = [...ids]
    next.splice(to, 0, next.splice(from, 1)[0])
    setOrderIds(next)
    reorder.mutate(next)
    const name = habits?.find((h) => h.id === id)?.name ?? 'Habit'
    setAnnounce(`Moved ${name} to position ${to + 1} of ${next.length}`)
  }

  // `habit` is the value from the interaction's start, so count_today is the
  // pre-interaction count; `count` is where it settled.
  const handleCommit = (habit: Habit, count: number) => {
    // Spark when this interaction tips the habit into "done" for the period.
    if (habit.count_today < habit.target && count >= habit.target) {
      setBursts((b) => ({ ...b, [habit.id]: (b[habit.id] ?? 0) + 1 }))
    }
    if (isToday) celebration.check(habit, count)
    commit.mutate({ habitId: habit.id, date: selectedDate, count: Math.min(habit.target, Math.max(0, count)) })
  }

  const keepGoing = (h: Habit) => requireOnline() && update.mutate({ id: h.id, data: { challenge_until: null } })

  const openCreate = () => {
    setEditing(null)
    setModalOpen(true)
  }
  const openEdit = (habit: Habit) => {
    setEditing(habit)
    setModalOpen(true)
  }

  const handleSubmit = (data: HabitCreate) => {
    if (!requireOnline()) return
    if (editing) update.mutate({ id: editing.id, data })
    else create.mutate(data)
    setModalOpen(false)
  }

  return (
    <div className="mx-auto min-h-full w-full max-w-md px-5 pb-48 pt-8">
      {/* header */}
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-3xl leading-tight tracking-tight text-balance">
            {isToday ? greeting() : parseISO(selectedDate).toLocaleDateString(undefined, { weekday: 'long' })}
          </h1>
          <div className="mt-1 flex items-center gap-2">
            <span className="nums text-sm text-muted">{longDate(parseISO(selectedDate))}</span>
            <AnimatePresence>
              {!isToday && (
                <motion.button
                  key="jump"
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -6 }}
                  onClick={() => setSelectedDate(todayISO())}
                  className="flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold text-accent"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <CornerUpLeft size={12} strokeWidth={2.5} />
                  Today
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>
        <div className="flex flex-none items-center gap-2.5">
          {activeTotal > 0 && <ProgressRing value={progress} />}
          <div className="flex flex-col gap-2">
            <ThemeToggle />
            <motion.button
              aria-label="Statistics"
              title="Statistics"
              whileTap={{ scale: 0.92 }}
              onClick={() => setStatsOpen(true)}
              className="grid h-10 w-10 place-items-center rounded-full border text-ink"
              style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
            >
              <BarChart3 size={17} />
            </motion.button>
          </div>
        </div>
      </header>

      {/* day summary */}
      {activeTotal > 0 && (
        <div className="mt-6 flex items-center gap-3 text-sm text-muted">
          <span className="nums">
            <b className="text-ink">{doneCount}</b> of <b className="text-ink">{activeTotal}</b> lit today
          </span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--line)' }}>
            <motion.span
              className="block h-full rounded-full accent-gradient"
              animate={{ width: `${progress * 100}%` }}
              transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
            />
          </span>
        </div>
      )}

      {/* list */}
      <main className="mt-6">
        {isToday && habits && <ReviewCard habits={habits} today={selectedDate} onOpen={() => setReviewOpen(true)} />}
        {total > 0 && <MoodRow key={selectedDate} date={selectedDate} isToday={isToday} />}
        {isLoading && <SkeletonList />}
        {isError && (
          <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted" style={{ borderColor: 'var(--line)' }}>
            Couldn’t reach the server. Is the backend running?
          </div>
        )}
        {notSaved && (
          <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted" style={{ borderColor: 'var(--line)' }}>
            You’re offline, and this day isn’t saved on this device. It loads when you’re back online.
          </div>
        )}
        {!isLoading && !isError && !notSaved && total === 0 && <EmptyState onAdd={openCreate} archived={archived.length} />}
        {total > 0 && (
          <Reorder.Group
            as="ul"
            aria-label="Habits"
            axis="y"
            values={orderIds}
            onReorder={setOrderIds}
            variants={listContainer}
            initial="hidden"
            animate="show"
            className="flex flex-col gap-3"
          >
            <AnimatePresence>
              {orderedHabits.map((habit) => (
                <HabitCard
                  key={habit.id}
                  habit={habit}
                  selectedDate={selectedDate}
                  burst={bursts[habit.id] ?? 0}
                  onPreview={preview}
                  onCommit={handleCommit}
                  onEdit={openEdit}
                  onArchive={requestArchive}
                  onRestore={(h) => requireOnline() && restoreHabit.mutate(h.id)}
                  onSkip={(h, skip) => requireOnline() && pauseHabit.mutate({ id: h.id, until: skip ? todayISO() : null })}
                  onKeepGoing={keepGoing}
                  onOpenDetail={setDetail}
                  onReorderCommit={commitOrder}
                  onMove={moveHabit}
                />
              ))}
            </AnimatePresence>
          </Reorder.Group>
        )}

        {/* quiet footer links: the archive (when non-empty), backup, account */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-1">
          <AnimatePresence>
            {archived.length > 0 && (
              <motion.button
                key="archived"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => setArchiveOpen(true)}
                className="flex items-center gap-1.5 rounded-full px-2.5 py-2 text-sm text-muted transition-colors hover:bg-line/60"
              >
                <Archive size={15} />
                <span>
                  Archived <span className="nums">· {archived.length}</span>
                </span>
                <ChevronRight size={14} className="max-[420px]:hidden" />
              </motion.button>
            )}
          </AnimatePresence>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => setReviewOpen(true)}
            className="flex items-center gap-1.5 rounded-full px-2.5 py-2 text-sm text-muted transition-colors hover:bg-line/60"
          >
            <CalendarCheck size={15} />
            <span>Week</span>
            <ChevronRight size={14} className="max-[420px]:hidden" />
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => setBackupOpen(true)}
            className="flex items-center gap-1.5 rounded-full px-2.5 py-2 text-sm text-muted transition-colors hover:bg-line/60"
          >
            <HardDriveDownload size={15} />
            <span>Backup</span>
            <ChevronRight size={14} className="max-[420px]:hidden" />
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => setAccountOpen(true)}
            className="flex items-center gap-1.5 rounded-full px-2.5 py-2 text-sm text-muted transition-colors hover:bg-line/60"
          >
            <UserRound size={15} />
            <span>Account</span>
            <ChevronRight size={14} className="max-[420px]:hidden" />
          </motion.button>
        </div>
      </main>

      {/* FAB */}
      {total > 0 && (
        <motion.button
          onClick={openCreate}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.96 }}
          className="accent-gradient fixed bottom-[108px] left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full px-6 py-3.5 font-semibold"
          style={{ color: 'var(--btn-ink)', boxShadow: '0 14px 34px -10px var(--accent)' }}
        >
          <Plus size={18} strokeWidth={2.5} />
          New habit
        </motion.button>
      )}

      {/* date timeline — docked at the bottom, travels the whole screen in time.
          Kept when everything is archived: past days still hold their history.
          Kept on any other day too, so a day that's loading (or can't load
          offline) doesn't take the way to the next one with it. */}
      {(total > 0 || archived.length > 0 || !isToday || notSaved) && (
        <div
          className="fixed inset-x-0 bottom-0 z-30"
          style={{
            borderTop: '1px solid var(--line)',
            background: 'color-mix(in srgb, var(--surface) 85%, transparent)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
          }}
        >
          <div className="mx-auto max-w-md px-2 pb-[max(8px,env(safe-area-inset-bottom))]">
            <DateStrip selected={selectedDate} onSelect={setSelectedDate} />
          </div>
        </div>
      )}

      <AddHabitModal
        open={modalOpen}
        editing={editing}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
      />

      <HabitDetailView
        habit={detailHabit}
        onClose={() => setDetail(null)}
        onEdit={(h) => {
          setDetail(null)
          openEdit(h)
        }}
        onArchive={(h) => {
          setDetail(null)
          requestArchive(h)
        }}
        onRestore={(h) => requireOnline() && restoreHabit.mutate(h.id)}
        onKeepGoing={keepGoing}
      />

      {/* screen-reader announcements (keyboard reorder) */}
      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>

      <Celebration party={celebration.party} onClose={celebration.close} />
      <StatsView open={statsOpen} onClose={() => setStatsOpen(false)} />
      <ReviewView open={reviewOpen} onClose={() => setReviewOpen(false)} />
      <BackupView open={backupOpen} onClose={() => setBackupOpen(false)} />
      <AccountView open={accountOpen} onClose={() => setAccountOpen(false)} />

      <ArchivedView
        open={archiveOpen}
        habits={archived}
        onClose={() => setArchiveOpen(false)}
        onRestore={(h) => requireOnline() && restoreHabit.mutate(h.id)}
        onOpen={setDetail}
      />

      {/* undo toast — appears after archiving; Undo restores the habit */}
      <AnimatePresence>
        {archivedToast && (
          <motion.div
            key={archivedToast.id}
            initial={{ y: 24, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 24, opacity: 0, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="fixed bottom-[116px] left-1/2 z-50 flex w-[min(92vw,26rem)] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border"
            style={{ background: 'var(--surface)', borderColor: 'var(--line)', boxShadow: 'var(--shadow)' }}
            role="status"
          >
            <div className="flex items-center gap-3 px-4 py-3">
              <span
                className="grid h-8 w-8 flex-none place-items-center rounded-full"
                style={{ background: 'color-mix(in srgb, #f59e0b 20%, var(--surface))', color: '#f59e0b' }}
              >
                <Archive size={15} />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">
                Archived <b className="font-semibold">{archivedToast.name}</b>
              </span>
              <button
                onClick={undoArchive}
                className="flex flex-none items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-accent transition-colors hover:bg-line/60"
              >
                <RotateCcw size={14} />
                Undo
              </button>
            </div>
            {/* countdown bar — empties over the undo window */}
            <motion.span
              className="block h-0.5 accent-gradient"
              initial={{ width: '100%' }}
              animate={{ width: '0%' }}
              transition={{ duration: 4.5, ease: 'linear' }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function SkeletonList() {
  return (
    <div className="flex flex-col gap-3">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="h-[74px] animate-pulse rounded-[20px]"
          style={{ background: 'var(--surface-2)' }}
        />
      ))}
    </div>
  )
}
