// React Query hooks for a habit's completion history (detail view + heatmap).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../api/client'
import { offlineKeys, offlineRetry, sendCount, type CountVars } from '../../lib/offline'
import type { DayCount } from '../../api/types'
import { habitKeys } from '../habits/queries'

export const completionKeys = {
  range: (habitId: string, from: string, to: string) =>
    ['completions', habitId, from, to] as const,
}

/** Each day's progress count for a habit within [from, to]. */
export function useCompletions(habitId: string, from: string, to: string) {
  return useQuery({
    queryKey: completionKeys.range(habitId, from, to),
    queryFn: () => api.listCompletions(habitId, from, to),
  })
}

/** Set one day's exact count (heatmap backfill/edit), optimistic.
 *
 *  Absolute counts, so a repeat is harmless. Writes for a habit run one at a
 *  time (mutation `scope`), so rapid taps can't land out of order, and the
 *  refetch waits until the last one settles so it can't flash a stale value
 *  between taps. */
export function useSetDayCount(habitId: string, from: string, to: string) {
  const qc = useQueryClient()
  const key = completionKeys.range(habitId, from, to)
  const mutationKey = [...offlineKeys.dayCount, habitId] as const
  // Works offline: pauses, is saved, and is sent when back online (lib/offline).
  return useMutation({
    mutationKey,
    networkMode: 'online',
    scope: { id: `set-day-count-${habitId}` },
    ...offlineRetry,
    // Variables carry the habit too, so a write restored after a reload is
    // self-contained (lib/offline).
    mutationFn: (vars: CountVars) => sendCount(vars),
    onMutate: async ({ date, count }: CountVars) => {
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<DayCount[]>(key)
      qc.setQueryData<DayCount[]>(key, (old = []) => {
        const rest = old.filter((d) => d.date !== date)
        const next = count > 0 ? [...rest, { date, count }] : rest
        return next.sort((a, b) => a.date.localeCompare(b.date))
      })
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev)
    },
    onSettled: () => {
      // Still more writes queued for this habit → let the last one refetch.
      if (qc.isMutating({ mutationKey }) > 1) return
      qc.invalidateQueries({ queryKey: key })
      qc.invalidateQueries({ queryKey: habitKeys.all }) // streak / today's card
      qc.invalidateQueries({ queryKey: ['day-summary'] }) // date-strip rings
    },
  })
}
