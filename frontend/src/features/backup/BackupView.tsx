// Backup & restore: download everything (a full JSON backup, or a CSV for
// spreadsheets) and import a backup file. Import only *adds* — it never
// deletes or overwrites; habits already here (same name + start day) are
// skipped. The file is checked first and shown before anything is imported.

import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronLeft, FileDown, FileSpreadsheet, FileUp, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, type ApiError } from '../../api/client'
import type { ImportResult } from '../../api/types'
import { overlay } from '../../lib/motion'
import { useExitingPointerStyle } from '../../lib/presence'
import { useScrollLock } from '../../lib/scrollLock'
import { requireOnline } from '../../lib/offline'
import { useDialogFocus } from '../../lib/a11y'

interface Props {
  open: boolean
  onClose: () => void
}

export function BackupView({ open, onClose }: Props) {
  useScrollLock(open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  return createPortal(<AnimatePresence>{open && <Sheet key="backup" onClose={onClose} />}</AnimatePresence>, document.body)
}

/** What a picked file holds, shown before importing. */
interface Preview {
  fileName: string
  data: unknown
  habits: number
  days: number
  notes: number
  moods: number
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Sheet({ onClose }: { onClose: () => void }) {
  const exiting = useExitingPointerStyle()
  const qc = useQueryClient()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'json' | 'csv' | 'import' | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const download = async (kind: 'json' | 'csv') => {
    if (!requireOnline()) return
    setBusy(kind)
    setError(null)
    try {
      const { blob, name } = await api.downloadBackup(kind)
      save(blob, name)
    } catch {
      setError('Couldn’t create the file. Is the server running?')
    } finally {
      setBusy(null)
    }
  }

  const pick = async (file: File | undefined) => {
    setResult(null)
    setError(null)
    setPreview(null)
    if (!file) return
    try {
      const data = JSON.parse(await file.text()) as { format?: string; habits?: unknown; moods?: unknown[] }
      if (data?.format !== 'eos-backup' || !Array.isArray(data.habits)) throw new Error('format')
      const habits = data.habits as { completions?: unknown[]; notes?: unknown[] }[]
      setPreview({
        fileName: file.name,
        data,
        habits: habits.length,
        days: habits.reduce((n, h) => n + (h.completions?.length ?? 0), 0),
        notes: habits.reduce((n, h) => n + (h.notes?.length ?? 0), 0),
        moods: data.moods?.length ?? 0,
      })
    } catch {
      setError('That file isn’t an Eos backup (a .json file made by “Download backup”).')
    } finally {
      if (fileRef.current) fileRef.current.value = '' // same file can be picked again
    }
  }

  const runImport = async () => {
    if (!preview || !requireOnline()) return
    setBusy('import')
    setError(null)
    try {
      const r = await api.importBackup(preview.data)
      setResult(r)
      setPreview(null)
      await qc.invalidateQueries() // habits, archive, rings, heatmaps, notes, stats
    } catch (e) {
      const msg = (e as ApiError).message
      setError(`Nothing was imported — the file has a problem. ${msg && msg.length < 200 ? msg : ''}`.trim())
    } finally {
      setBusy(null)
    }
  }

  return (
    <motion.div
      ref={dialogRef}
      aria-modal="true"
      className="fixed inset-0 z-[80] flex justify-center overflow-y-auto overscroll-contain outline-none"
      variants={overlay}
      initial="hidden"
      animate="show"
      exit="exit"
      role="dialog"
      aria-label="Backup and restore"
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
          <button aria-label="Back" onClick={onClose} className="grid h-9 w-9 flex-none place-items-center rounded-full text-muted hover:bg-line/60">
            <ChevronLeft size={20} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="font-display text-xl tracking-tight">Backup</div>
            <div className="text-[0.75rem] text-muted">Your habits, every day’s progress, notes and moods.</div>
          </div>
        </div>

        <h3 className="nums mb-2.5 mt-6 text-[0.66rem] uppercase tracking-[0.16em] text-muted">Download</h3>
        <div className="flex flex-col gap-2.5">
          <Action
            icon={<FileDown size={18} />}
            title="Download backup"
            sub="A .json file with everything — keep it safe; it can restore your data."
            busy={busy === 'json'}
            onClick={() => download('json')}
          />
          <Action
            icon={<FileSpreadsheet size={18} />}
            title="Download for spreadsheets"
            sub="A .csv file: one row per habit and day, with counts and notes."
            busy={busy === 'csv'}
            onClick={() => download('csv')}
          />
        </div>

        <h3 className="nums mb-2.5 mt-6 text-[0.66rem] uppercase tracking-[0.16em] text-muted">Restore</h3>
        <Action
          icon={<FileUp size={18} />}
          title="Import a backup file"
          sub="Adds its habits. Nothing here is deleted or changed; habits you already have are skipped."
          onClick={() => fileRef.current?.click()}
        />
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          aria-label="Backup file"
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0])}
        />

        <AnimatePresence initial={false}>
          {preview && (
            <motion.div
              key="preview"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-3 rounded-2xl border p-4" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }} role="status">
                <div className="truncate text-sm font-semibold text-ink">{preview.fileName}</div>
                <div className="nums mt-1 text-[0.78rem] text-muted">
                  {preview.habits} {preview.habits === 1 ? 'habit' : 'habits'} · {preview.days} days of progress · {preview.notes}{' '}
                  {preview.notes === 1 ? 'note' : 'notes'}
                  {preview.moods > 0 && ` · ${preview.moods} ${preview.moods === 1 ? 'mood' : 'moods'}`}
                </div>
                <div className="mt-3 flex justify-end gap-2">
                  <button onClick={() => setPreview(null)} className="rounded-full px-3.5 py-1.5 text-xs font-medium text-muted hover:bg-line/60">
                    Cancel
                  </button>
                  <button
                    onClick={runImport}
                    disabled={busy === 'import'}
                    className="accent-gradient rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
                    style={{ color: 'var(--btn-ink)' }}
                  >
                    {busy === 'import' ? 'Importing…' : 'Import'}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {result && (
          <div className="mt-3 flex gap-3 rounded-2xl border p-4 text-[0.8rem]" style={{ borderColor: 'color-mix(in srgb, #34d399 40%, var(--line))', background: 'color-mix(in srgb, #34d399 8%, var(--surface-2))' }} role="status">
            <Check size={18} className="mt-0.5 flex-none" style={{ color: '#34d399' }} />
            <div className="text-ink">
              Imported {result.imported} {result.imported === 1 ? 'habit' : 'habits'} ({result.completions} days, {result.notes}{' '}
              {result.notes === 1 ? 'note' : 'notes'}
              {result.moods > 0 && `, ${result.moods} ${result.moods === 1 ? 'mood' : 'moods'}`}).
              {result.skipped.length > 0 && (
                <div className="mt-1 text-muted">Already here, skipped: {result.skipped.join(', ')}.</div>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3 flex gap-3 rounded-2xl border p-4 text-[0.8rem]" style={{ borderColor: 'color-mix(in srgb, #fb7185 40%, var(--line))' }} role="alert">
            <TriangleAlert size={18} className="mt-0.5 flex-none" style={{ color: '#fb7185' }} />
            <div className="text-ink">{error}</div>
          </div>
        )}
      </motion.div>
    </motion.div>
  )
}

function Action({ icon, title, sub, busy, onClick }: { icon: React.ReactNode; title: string; sub: string; busy?: boolean; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.985 }}
      onClick={onClick}
      disabled={busy}
      className="flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors hover:bg-line/30 disabled:opacity-60"
      style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}
    >
      <span className="grid h-10 w-10 flex-none place-items-center rounded-xl text-accent" style={{ background: 'color-mix(in srgb, var(--accent) 14%, var(--surface))' }}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{busy ? 'Preparing…' : title}</span>
        <span className="block text-[0.72rem] leading-snug text-muted">{sub}</span>
      </span>
    </motion.button>
  )
}
