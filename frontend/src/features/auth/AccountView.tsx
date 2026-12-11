// Account sheet: who is signed in, change the password, sign out.

import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronLeft, LogOut, TriangleAlert, UserRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ApiError } from '../../api/client'
import { useDialogFocus } from '../../lib/a11y'
import { overlay } from '../../lib/motion'
import { requireOnline } from '../../lib/offline'
import { useExitingPointerStyle } from '../../lib/presence'
import { useScrollLock } from '../../lib/scrollLock'
import { useChangePassword, useLogout, useMe } from './queries'

const MIN = 8

interface Props {
  open: boolean
  onClose: () => void
}

export function AccountView({ open, onClose }: Props) {
  useScrollLock(open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  return createPortal(<AnimatePresence>{open && <Sheet key="account" onClose={onClose} />}</AnimatePresence>, document.body)
}

function Field({ id, label, value, onChange, autoComplete }: { id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  return (
    <div className="mt-3">
      <label htmlFor={id} className="block text-[0.75rem] font-medium text-muted">
        {label}
      </label>
      <input
        id={id}
        type="password"
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-xl border bg-transparent px-3.5 py-2.5 text-base outline-none focus:border-accent"
        style={{ borderColor: 'var(--line)' }}
      />
    </div>
  )
}

function Sheet({ onClose }: { onClose: () => void }) {
  const exiting = useExitingPointerStyle()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  const { data: me } = useMe()
  const logout = useLogout()
  const change = useChangePassword()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    setDone(false)
    if (next.length < MIN) return setProblem(`The new password needs at least ${MIN} characters.`)
    if (next !== repeat) return setProblem('The new passwords don’t match.')
    if (!requireOnline()) return
    setProblem(null)
    change.mutate(
      { current, next },
      {
        onSuccess: () => {
          setDone(true)
          setCurrent('')
          setNext('')
          setRepeat('')
        },
        onError: (err) =>
          setProblem(err instanceof ApiError ? err.message : 'Couldn’t reach the server. Try again.'),
      },
    )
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
      aria-label="Account"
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
          <div className="font-display text-xl tracking-tight">Account</div>
        </div>

        <div className="mt-5 flex items-center gap-3 rounded-2xl border p-3.5" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}>
          <span className="grid h-10 w-10 flex-none place-items-center rounded-xl text-accent" style={{ background: 'color-mix(in srgb, var(--accent) 14%, var(--surface))' }}>
            <UserRound size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.72rem] text-muted">Signed in as</span>
            <span className="block truncate text-sm font-semibold text-ink">{me?.email}</span>
          </span>
        </div>

        <h3 className="nums mb-1 mt-6 text-[0.66rem] uppercase tracking-[0.16em] text-muted">Change password</h3>
        <form onSubmit={save} noValidate>
          {/* For password managers: which account this is. */}
          <input type="email" autoComplete="username" value={me?.email ?? ''} readOnly hidden />
          <Field id="pw-current" label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
          <Field id="pw-new" label={`New password (at least ${MIN} characters)`} value={next} onChange={setNext} autoComplete="new-password" />
          <Field id="pw-repeat" label="Repeat new password" value={repeat} onChange={setRepeat} autoComplete="new-password" />
          {problem && (
            <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[0.8rem] text-ink" style={{ borderColor: 'color-mix(in srgb, #fb7185 40%, var(--line))' }}>
              <TriangleAlert size={16} className="mt-0.5 flex-none" style={{ color: '#fb7185' }} />
              {problem}
            </div>
          )}
          {done && (
            <div role="status" className="mt-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[0.8rem] text-ink" style={{ borderColor: 'color-mix(in srgb, #34d399 40%, var(--line))' }}>
              <Check size={16} className="mt-0.5 flex-none" style={{ color: '#34d399' }} />
              Password changed. Your other devices are signed out.
            </div>
          )}
          <button
            type="submit"
            disabled={change.isPending || !current || !next || !repeat}
            className="accent-gradient mt-4 w-full rounded-full py-2.5 text-sm font-semibold disabled:opacity-40"
            style={{ color: 'var(--btn-ink)' }}
          >
            {change.isPending ? 'Saving…' : 'Change password'}
          </button>
        </form>

        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          disabled={logout.isPending}
          onClick={() => requireOnline() && logout.mutate()}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-full border py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-line/40 disabled:opacity-50"
          style={{ borderColor: 'var(--line)' }}
        >
          <LogOut size={16} />
          {logout.isPending ? 'Signing out…' : 'Sign out'}
        </motion.button>
      </motion.div>
    </motion.div>
  )
}
