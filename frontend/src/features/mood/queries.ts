import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../api/client'
import type { DayMood } from '../../api/types'
import { offlineKeys, offlineRetry, sendMood, type MoodVars } from '../../lib/offline'

const moodKey = ['mood'] as const

/** Every day's mood — one small list, so any day (and offline) reads from it. */
export function useMoods() {
  return useQuery({ queryKey: moodKey, queryFn: api.listMoods })
}

export function useMoodInsights() {
  return useQuery({
    queryKey: ['mood-insights'] as const,
    queryFn: api.getMoodInsights,
    staleTime: 0,
    refetchOnMount: 'always',
  })
}

/** Set or clear a day's mood — optimistic, works offline (lib/offline). */
export function useSetMood() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: offlineKeys.mood,
    networkMode: 'online',
    scope: { id: 'set-mood' }, // in order
    ...offlineRetry,
    mutationFn: (vars: MoodVars) => sendMood(vars),
    onMutate: async ({ date, mood }: MoodVars) => {
      await qc.cancelQueries({ queryKey: moodKey })
      const prev = qc.getQueryData<DayMood[]>(moodKey)
      qc.setQueryData<DayMood[]>(moodKey, (old = []) => {
        const rest = old.filter((m) => m.date !== date)
        return mood === null ? rest : [...rest, { date, mood }].sort((a, b) => a.date.localeCompare(b.date))
      })
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(moodKey, ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: moodKey }),
  })
}
