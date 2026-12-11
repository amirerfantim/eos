// React Query hooks for a habit's day notes.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../api/client'
import { offlineKeys, offlineRetry, sendNote, type NoteVars } from '../../lib/offline'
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
    mutationKey: [...offlineKeys.note, habitId],
    networkMode: 'online', // works offline (lib/offline)
    scope: { id: `set-note-${habitId}` },
    ...offlineRetry,
    // Variables carry the habit too (self-contained after a reload).
    mutationFn: (vars: NoteVars) => sendNote(vars),
    onMutate: async ({ date, text }: NoteVars) => {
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
