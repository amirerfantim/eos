// React Query hooks for a habit's day notes.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../api/client'
import type { DayNote } from '../../api/types'

export const noteKeys = {
  habit: (habitId: string) => ['notes', habitId] as const,
}

/** All of a habit's notes, newest day first. */
export function useNotes(habitId: string) {
  return useQuery({ queryKey: noteKeys.habit(habitId), queryFn: () => api.listNotes(habitId) })
}

/** Set (or with empty text, delete) a day's note — optimistic, newest first. */
export function useSetNote(habitId: string) {
  const qc = useQueryClient()
  const key = noteKeys.habit(habitId)
  return useMutation({
    mutationKey: ['set-note', habitId],
    scope: { id: `set-note-${habitId}` },
    mutationFn: ({ date, text }: DayNote) => api.setNote(habitId, date, text),
    onMutate: async ({ date, text }) => {
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<DayNote[]>(key)
      qc.setQueryData<DayNote[]>(key, (old = []) => {
        const rest = old.filter((n) => n.date !== date)
        const next = text.trim() ? [...rest, { date, text: text.trim() }] : rest
        return next.sort((a, b) => b.date.localeCompare(a.date))
      })
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  })
}
