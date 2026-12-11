// The sign-in screen. Eos has one account (made from the command line), so
// there's no sign-up link — just email + password. Works with password
// managers (real <form>, autocomplete hints).

import { useMutationState } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { Eye, EyeOff, TriangleAlert } from 'lucide-react'
import { useId, useState } from 'react'
import { ApiError } from '../../api/client'
import { requireOnline } from '../../lib/offline'
import { useLogin } from './queries'

export function LoginView() {
  const login = useLogin()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const errorId = useId()
  // Changes made before the session ran out, waiting to be sent.
  const waiting = useMutationState({ filters: { status: 'pending' } }).length

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password || login.isPending || !requireOnline()) return
    login.mutate({ email: email.trim(), password })
  }

  const error = login.error
    ? login.error instanceof ApiError
      ? login.error.message
      : 'Couldn’t reach the server. Check your connection and try again.'
    : null

  return (
    <main className="mx-auto flex min-h-full w-full max-w-sm flex-col justify-center px-5 py-12">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 26 }}
      >
        <div className="mb-8 flex flex-col items-center text-center">
          <motion.img
            src="/icon.svg"
            alt=""
            width={64}
            height={64}
            className="mb-5 h-16 w-16 rounded-[20px]"
            style={{ boxShadow: '0 12px 40px -12px var(--accent)' }}
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 20, delay: 0.05 }}
          />
          <h1 className="font-display text-3xl tracking-tight">Welcome back</h1>
          <p className="mt-1.5 text-sm text-muted">Sign in to keep your light alive.</p>
        </div>

        <form
          onSubmit={submit}
          className="rounded-[28px] border p-6"
          style={{ background: 'var(--surface)', borderColor: 'var(--line)', boxShadow: 'var(--shadow)' }}
          aria-describedby={error ? errorId : undefined}
          noValidate
        >
          <label className="block text-[0.78rem] font-medium text-muted" htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 w-full rounded-xl border bg-transparent px-3.5 py-2.5 text-base outline-none focus:border-accent"
            style={{ borderColor: 'var(--line)' }}
          />

          <label className="mt-4 block text-[0.78rem] font-medium text-muted" htmlFor="login-password">
            Password
          </label>
          <div className="relative mt-1.5">
            <input
              id="login-password"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border bg-transparent py-2.5 pl-3.5 pr-11 text-base outline-none focus:border-accent"
              style={{ borderColor: 'var(--line)' }}
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? 'Hide password' : 'Show password'}
              aria-pressed={show}
              className="absolute inset-y-0 right-1 my-auto grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-line/60"
            >
              {show ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>

          {error && (
            <div
              id={errorId}
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[0.8rem] text-ink"
              style={{ borderColor: 'color-mix(in srgb, #fb7185 40%, var(--line))' }}
            >
              <TriangleAlert size={16} className="mt-0.5 flex-none" style={{ color: '#fb7185' }} />
              {error}
            </div>
          )}

          <motion.button
            type="submit"
            whileTap={{ scale: 0.98 }}
            disabled={login.isPending || !email.trim() || !password}
            className="accent-gradient mt-5 w-full rounded-full py-3 font-semibold disabled:opacity-40"
            style={{ color: 'var(--btn-ink)' }}
          >
            {login.isPending ? 'Signing in…' : 'Sign in'}
          </motion.button>
        </form>

        {waiting > 0 && (
          <p className="nums mt-4 text-center text-[0.8rem] text-muted" role="status">
            {waiting} {waiting === 1 ? 'change is' : 'changes are'} waiting. {waiting === 1 ? 'It' : 'They'} will be saved after
            you sign in.
          </p>
        )}
      </motion.div>
    </main>
  )
}
