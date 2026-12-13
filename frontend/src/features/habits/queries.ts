// React Query hooks for habits. The completion stepper is optimistic so the UI
// (fill, streak, day ring) reacts instantly; the server response then
// reconciles the exact streak.
//
// Habit lists are keyed by the *day being viewed* (`['habits', 'YYYY-MM-DD']`),
// so the date timeline can travel back in time: each day is its own cache
// entry, all under the `['habits']` prefix. Mutations that change the habit set
// (delete, reorder) therefore update every cached day, not just today's.

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useCallback } from 'react'
import { api } from '../../api/client'
import type { DaySummary, Habit, HabitCreate, HabitUpdate } from '../../api/types'
import { addDays, isoDate, parseISO, todayISO } from '../../lib/date'
import { offlineKeys, offlineRetry, sendCount } from '../../lib/offline'

export const habitKeys = {
  all: ['habits'] as const,
  on: (day: string) => ['habits', day] as const,
  archived: ['habits', 'archived'] as const,
}

/** True for a per-day list key (`['habits', 'YYYY-MM-DD']`) on or after `day`. */
function isDayKeyFrom(key: readonly unknown[], day: string): boolean {
  const k = key[1]
  return typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k) && k >= day
}

/** List habits with stats reckoned as of `on` (defaults to today). */
export function useHabits(on?: string) {
  const day = on ?? todayISO()
  return useQuery({
    queryKey: habitKeys.on(day),
    queryFn: () => api.listHabits(on),
  })
}

/** Per-day completion tallies for the date strip rings. */
export function useDaySummaries(from: string, to: string) {
  return useQuery({
    queryKey: ['day-summary', from, to] as const,
    queryFn: () => api.listDaySummaries(from, to),
  })
}

export function useCreateHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: HabitCreate) => api.createHabit(data),
    onSuccess: () => invalidateHabits(qc),
  })
}

export function useUpdateHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: HabitUpdate }) => api.updateHabit(id, data),
    onSuccess: () => {
      invalidateHabits(qc)
      // A start-date change (or any edit) can shift which days a habit counts
      // toward — and can delete completions outright (see habits.service
      // .update_habit) — so the date-strip rings and the habit's own heatmap
      // both need a fresh pull too.
      qc.invalidateQueries({ queryKey: ['day-summary'] })
      qc.invalidateQueries({ queryKey: ['completions'] })
    },
  })
}

/** Archived habits (most recent first). Lives under the `['habits']` prefix so
 *  every habit invalidation refreshes it too. */
export function useArchivedHabits() {
  return useQuery({
    queryKey: habitKeys.archived,
    queryFn: () => api.listArchived(),
  })
}

/** After the habit set changes, refresh lists, the archive, rings, heatmaps. */
function invalidateAfterSetChange(qc: QueryClient) {
  invalidateHabits(qc) // every day's list + the archive (same prefix)
  qc.invalidateQueries({ queryKey: ['day-summary'] })
}

/** Archive a habit — optimistic: it leaves the lists for today and later at
 *  once (earlier days keep it; they were part of its history). */
export function useArchiveHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.archiveHabit(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: habitKeys.all })
      const prev = qc.getQueriesData<Habit[]>({ queryKey: habitKeys.all })
      const today = todayISO()
      qc.setQueriesData<Habit[]>(
        { queryKey: habitKeys.all, predicate: (q) => isDayKeyFrom(q.queryKey, today) },
        (old) => old?.filter((h) => h.id !== id) ?? old,
      )
      return { prev }
    },
    onError: (_e, _id, ctx) => restore(qc, ctx?.prev),
    onSettled: () => invalidateAfterSetChange(qc),
  })
}

/** Restore an archived habit (also the Undo after archiving). */
export function useRestoreHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.restoreHabit(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: habitKeys.archived })
      const prev = qc.getQueryData<Habit[]>(habitKeys.archived)
      qc.setQueryData<Habit[]>(habitKeys.archived, (old) => old?.filter((h) => h.id !== id))
      return { prev }
    },
    onError: (_e, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(habitKeys.archived, ctx.prev)
    },
    onSettled: () => invalidateAfterSetChange(qc),
  })
}

/** `h` (as listed for `today`) after pausing until a day, or resuming (null) —
 *  the same rule as the server's habits/service.py. */
function withPause(h: Habit, today: string, until: string | null): Habit {
  const others = h.pauses.filter((p) => !(p.start <= today && today <= p.end))
  const current = h.pauses.find((p) => p.start <= today && today <= p.end)
  const pauses = until
    ? [...others, { start: current?.start ?? today, end: until }]
    : current && current.start < today
      ? [...others, { start: current.start, end: isoDate(addDays(parseISO(today), -1)) }]
      : others
  return { ...h, pauses, paused_today: until !== null, paused_until: until }
}

/** Pause / resume. Changes which days count, so the rings, heatmap and
 *  statistics refresh too. */
export function usePauseHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, until }: { id: string; until: string | null }) =>
      until ? api.pauseHabit(id, until) : api.resumeHabit(id),
    // Optimistic on today's list, so the card and the ring answer the tap.
    onMutate: async ({ id, until }) => {
      await qc.cancelQueries({ queryKey: habitKeys.all })
      const today = todayISO()
      const prev = qc.getQueriesData<Habit[]>({ queryKey: habitKeys.on(today) })
      qc.setQueryData<Habit[]>(habitKeys.on(today), (old) =>
        old?.map((h) => (h.id === id ? withPause(h, today, until) : h)),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.prev),
    onSettled: () => {
      invalidateAfterSetChange(qc)
      qc.invalidateQueries({ queryKey: ['stats'] })
    },
  })
}

/** Delete a habit forever, history included (only offered from the archive). */
export function useDeleteHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.deleteHabit(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: habitKeys.all })
      // Snapshot + drop the habit from every cached list (days + archive).
      const prev = qc.getQueriesData<Habit[]>({ queryKey: habitKeys.all })
      qc.setQueriesData<Habit[]>({ queryKey: habitKeys.all }, (old) =>
        old?.filter((h) => h.id !== id) ?? old,
      )
      return { prev }
    },
    onError: (_e, _id, ctx) => restore(qc, ctx?.prev),
    onSettled: () => {
      invalidateAfterSetChange(qc)
      qc.invalidateQueries({ queryKey: ['completions'] })
    },
  })
}

/** Persist a new habit order (drag-reorder), optimistically across all days. */
export function useReorderHabits() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (ids: string[]) => api.reorderHabits(ids),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: habitKeys.all })
      const prev = qc.getQueriesData<Habit[]>({ queryKey: habitKeys.all })
      const rank = new Map(ids.map((id, i) => [id, i]))
      qc.setQueriesData<Habit[]>({ queryKey: habitKeys.all }, (old) => {
        if (!old) return old
        return old
          .map((h) => (rank.has(h.id) ? { ...h, order: rank.get(h.id)! } : h))
          .sort((a, b) => a.order - b.order)
      })
      return { prev }
    },
    onError: (_e, _ids, ctx) => restore(qc, ctx?.prev),
    onSettled: () => invalidateHabits(qc),
  })
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** Set a habit's progress count for the day `on` (used by the +/- stepper).
 *
 * Returns `preview` (instant, cache-only) and `commit` (persists to the server).
 * The stepper calls `preview` on every tick — including while long-pressing —
 * so the UI counts smoothly, then `commit`s the final value once on release.
 * This avoids firing (and racing) a request per tick during a rapid hold.
 */
export function useSetCount(on: string) {
  const qc = useQueryClient()

  const preview = useCallback(
    (habitId: string, count: number) => {
      qc.setQueryData<Habit[]>(habitKeys.on(on), (old) =>
        old?.map((h) => {
          if (h.id !== habitId) return h
          const next = clamp(count, 0, h.target)
          const wasMet = h.done_today
          const nowMet = next >= h.target
          let current = h.current_streak
          let best = h.best_streak
          if (!wasMet && nowMet) {
            current += 1
            best = Math.max(best, current)
          } else if (wasMet && !nowMet) {
            current = Math.max(0, current - 1)
          }
          return { ...h, count_today: next, done_today: nowMet, current_streak: current, best_streak: best }
        }) ?? [],
      )
    },
    [qc, on],
  )

  // Works offline: pauses, is saved, and is sent when back online (lib/offline).
  const commit = useMutation({
    mutationKey: offlineKeys.count,
    networkMode: 'online',
    scope: { id: 'set-count' }, // in order
    ...offlineRetry,
    mutationFn: sendCount,
    onMutate: async () => {
      // The preview already updated the cache; just stop an in-flight refetch
      // from clobbering it before the write lands.
      await qc.cancelQueries({ queryKey: habitKeys.on(on) })
    },
    onSettled: () => {
      invalidateHabits(qc)
      // Heatmap + strip rings read their own caches — refresh them too.
      qc.invalidateQueries({ queryKey: ['completions'] })
      qc.invalidateQueries({ queryKey: ['day-summary'] })
    },
  })

  return { preview, commit }
}

// --- shared helpers ---------------------------------------------------------

/** Invalidate every day's habit cache (prefix match on `['habits']`). */
function invalidateHabits(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: habitKeys.all })
}

/** Roll back an optimistic multi-day update from a getQueriesData snapshot. */
function restore(qc: QueryClient, prev?: [readonly unknown[], Habit[] | undefined][]) {
  prev?.forEach(([key, data]) => qc.setQueryData(key, data))
}

export type { DaySummary }
