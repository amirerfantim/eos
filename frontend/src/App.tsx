import { MotionConfig } from 'framer-motion'
import { useState } from 'react'
import { Ambient } from './components/Ambient'
import { OfflineBanner } from './components/OfflineBanner'
import { LoginView } from './features/auth/LoginView'
import { useMe, useSignedOutListener } from './features/auth/queries'
import { TodayView } from './features/dashboard/TodayView'
import { QUICK_PARAM, QuickView } from './features/quick/QuickView'
import { useSyncTimezone } from './features/settings/useSyncTimezone'

export default function App() {
  return (
    // Respect the OS "reduce motion" setting for every framer animation
    // (transforms are skipped; opacity/colour still fade).
    <MotionConfig reducedMotion="user">
      <Ambient />
      <OfflineBanner />
      <AuthGate />
    </MotionConfig>
  )
}

/** Signed in → the app; signed out → sign-in screen. Uses the saved account
 *  when offline, so the app still opens with no connection. */
function AuthGate() {
  useSignedOutListener()
  const me = useMe()
  if (me.data) return <SignedIn />
  if (me.data === null) return <LoginView />
  if (me.isError) return <Notice text="Couldn’t reach the server. Is the backend running?" retry={() => me.refetch()} />
  if (me.fetchStatus === 'paused') return <Notice text="You’re offline. Connect to the internet to sign in." />
  return null // first check, usually a few milliseconds
}

function SignedIn() {
  useSyncTimezone()
  // `/?quick` (the app icon's "Quick check-in" shortcut) opens the small
  // check-in screen; "Open full app" switches over without a reload.
  const [quick, setQuick] = useState(() => new URLSearchParams(window.location.search).has(QUICK_PARAM))
  if (quick) {
    return (
      <QuickView
        onOpenApp={() => {
          window.history.replaceState(null, '', '/')
          setQuick(false)
        }}
      />
    )
  }
  return <TodayView />
}

function Notice({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <main className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-4 px-5 text-center text-sm text-muted">
      <img src="/icon.svg" alt="" width={48} height={48} className="h-12 w-12 rounded-2xl opacity-80" />
      <p>{text}</p>
      {retry && (
        <button onClick={retry} className="rounded-full border px-4 py-2 font-semibold text-ink" style={{ borderColor: 'var(--line)' }}>
          Try again
        </button>
      )}
    </main>
  )
}
