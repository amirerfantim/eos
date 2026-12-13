// A habit's notes ("5 km, felt easy"), shown in its detail view: newest
// first, tap one to edit, add one for any day up to today. Read-only for an
// archived habit. `requestDay` lets the heatmap open the composer on a day.

import { AnimatePresence, motion } from 'framer-motion'
import { CalendarDays, NotebookPen, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ApiError } from '../../api/client'
import type { DayNote } from '../../api/types'
import { parseISO, todayISO } from '../../lib/date'
import { isWaitingForConnection } from '../../lib/offline'
import { useNotes, useSetNote } from './queries'

const MAX = 500
const SHOWN = 5

interface Props {
  habitId: string
  color: string
  readOnly?: boolean
  /** a day the heatmap asked to write a note for (changes → opens composer) */
  requestDay?: { date: string; nonce: number } | null
}

const fmt = (iso: string) =>
  parseISO(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

export function NotesPanel({ habitId, color, readOnly = false, requestDay }: Props) {
  const { data, fetchStatus } = useNotes(habitId)
  const notes = data ?? []
  const notSaved = isWaitingForConnection({ data, fetchStatus })
  const setNote = useSetNote(habitId)
  // Composer state; `seen` is the day's note as shown when it was opened ("" =
  // none), so a save can't overwrite one this device never showed.
  const [editing, setEditing] = useState<(DayNote & { seen: string }) | null>(null)
  const noteOn = (date: string) => notes.find((n) => n.date === date)?.text ?? ''
  const [showAll, setShowAll] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  const open = (date: string) => {
    if (readOnly) return
    setEditing({ date, text: noteOn(date), seen: noteOn(date) })
    requestAnimationFrame(() => boxRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }

  // The heatmap's "Note" button.
  useEffect(() => {
    if (requestDay) open(requestDay.date)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestDay])

  const save = () => {
    if (!editing) return
    setNote.mutate({ habitId, date: editing.date, text: editing.text, replaces: editing.seen })
    setEditing(null)
  }
  const remove = () => {
    if (!editing) return
    setNote.mutate({ habitId, date: editing.date, text: '', replaces: editing.seen })
    setEditing(null)
  }

  const visible = showAll ? notes : notes.slice(0, SHOWN)
  // A note merged from two devices can be longer than the usual limit.
  const limit = Math.max(MAX, editing?.seen.length ?? 0)
  const existing = editing ? notes.find((n) => n.date === editing.date) : undefined

  return (
    <section ref={boxRef} aria-label="Notes">
      <div className="mb-3 flex items-center justify-between">
        <div className="nums text-[0.66rem] uppercase tracking-[0.16em] text-muted">Notes</div>
        {!readOnly && !editing && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => open(todayISO())}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-ink"
            style={{ background: `color-mix(in srgb, ${color} 18%, var(--surface))` }}
          >
            <Plus size={13} style={{ color }} /> Add note
          </motion.button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {editing && (
          <motion.div
            key="composer"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
            className="overflow-hidden"
          >
            <div
              className="mb-3 rounded-2xl border p-3"
              style={{ background: 'var(--surface-2)', borderColor: `color-mix(in srgb, ${color} 35%, var(--line))` }}
            >
              {/* day — a native date input over a themed pill */}
              <label className="relative mb-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-ink" style={{ background: 'var(--surface)', boxShadow: 'inset 0 0 0 1px var(--line)' }}>
                <CalendarDays size={13} style={{ color }} />
                <span className="nums">{fmt(editing.date)}</span>
                <input
                  type="date"
                  value={editing.date}
                  max={todayISO()}
                  aria-label="Note day"
                  onChange={(e) => {
                    const d = e.target.value
                    if (d) setEditing({ date: d, text: noteOn(d) || editing.text, seen: noteOn(d) })
                  }}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
              </label>
              <textarea
                autoFocus
                value={editing.text}
                maxLength={limit}
                rows={3}
                aria-label="Note text"
                placeholder="How did it go? e.g. “5 km, felt easy”"
                onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save()
                  if (e.key === 'Escape') {
                    e.stopPropagation() // close the composer, not the whole sheet
                    setEditing(null)
                  }
                }}
                className="w-full resize-none rounded-xl border bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                style={{ borderColor: 'var(--line)' }}
              />
              {notSaved && (
                <p className="mt-2 text-[0.72rem] leading-snug text-muted">
                  You’re offline. If this day already has a note, this one is added below it.
                </p>
              )}
              <div className="mt-2 flex items-center gap-2">
                <span className="nums text-[0.66rem] text-muted" aria-live="polite">
                  {editing.text.length}/{limit}
                </span>
                <span className="flex-1" />
                {existing && (
                  <button
                    type="button"
                    onClick={remove}
                    aria-label="Delete note"
                    className="grid h-8 w-8 place-items-center rounded-full"
                    style={{ color: '#fb7185', background: 'color-mix(in srgb, #fb7185 12%, var(--surface))' }}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                <button type="button" onClick={() => setEditing(null)} className="rounded-full px-3 py-1.5 text-xs font-medium text-muted hover:bg-line/60">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={!editing.text.trim() && !existing}
                  className="rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
                  style={{ background: color, color: 'var(--btn-ink)' }}
                >
                  Save
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {setNote.isError && (
        <p className="mb-2 text-xs" style={{ color: '#fb7185' }} role="alert">
          {(setNote.error as ApiError | null)?.message ?? 'Couldn’t save the note.'}
        </p>
      )}

      {notes.length === 0 && !editing ? (
        <div className="flex items-center gap-2.5 rounded-2xl border border-dashed px-4 py-3.5 text-[0.8rem] text-muted" style={{ borderColor: 'var(--line)' }}>
          <NotebookPen size={16} className="flex-none" />
          {notSaved
            ? 'You’re offline. Notes load when you’re back online.'
            : readOnly
              ? 'No notes.'
              : 'No notes yet. Add how it went — it shows up on the heatmap.'}
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          <AnimatePresence initial={false}>
            {visible.map((n) => (
              <motion.li key={n.date} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => open(n.date)}
                  className="w-full rounded-2xl border px-3.5 py-2.5 text-left transition-colors enabled:hover:bg-line/30"
                  style={{ background: 'var(--surface-2)', borderColor: editing?.date === n.date ? color : 'var(--line)' }}
                >
                  <div className="nums text-[0.68rem] text-muted">{fmt(n.date)}</div>
                  <div className="mt-0.5 whitespace-pre-wrap break-words text-sm text-ink">{n.text}</div>
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {notes.length > SHOWN && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-xs font-medium text-muted hover:text-ink">
          {showAll ? 'Show fewer' : `Show all ${notes.length} notes`}
        </button>
      )}
    </section>
  )
}
