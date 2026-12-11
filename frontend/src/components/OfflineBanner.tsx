// Connection status pill: offline (with how many changes are waiting), syncing
// once back, and a short "needs a connection" flash when an online-only action
// is refused (see lib/offline).

import { onlineManager, useMutationState } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { CloudOff, RefreshCw, WifiOff } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'

function useOnline() {
  return useSyncExternalStore(
    (cb) => onlineManager.subscribe(cb),
    () => onlineManager.isOnline(),
  )
}

export function OfflineBanner() {
  const online = useOnline()
  // Writes waiting to be sent (paused while offline, or in flight on resume).
  const waiting = useMutationState({
    filters: { status: 'pending' },
    select: (m) => m.state.isPaused,
  })
  const queued = waiting.filter(Boolean).length
  // "Syncing" only while the offline queue drains after reconnecting — not
  // for every normal write while online.
  const [draining, setDraining] = useState(false)
  const [wasOffline, setWasOffline] = useState(!online)
  if (!online && !wasOffline) setWasOffline(true)
  if (online && wasOffline) {
    setWasOffline(false)
    if (waiting.length > 0) setDraining(true)
  }
  if (draining && waiting.length === 0) setDraining(false)
  const syncing = draining ? waiting.length : 0

  const [flash, setFlash] = useState(false)
  useEffect(() => {
    let t: number | undefined
    const on = () => {
      setFlash(true)
      window.clearTimeout(t)
      t = window.setTimeout(() => setFlash(false), 3500)
    }
    window.addEventListener('eos:needs-online', on)
    return () => {
      window.removeEventListener('eos:needs-online', on)
      window.clearTimeout(t)
    }
  }, [])

  let content: React.ReactNode = null
  let key = ''
  if (flash && !online) {
    key = 'flash'
    content = (
      <>
        <CloudOff size={14} /> That needs a connection
      </>
    )
  } else if (!online) {
    key = 'offline'
    content = (
      <>
        <WifiOff size={14} />
        {/* one short line — it sits over the header while offline */}
        <span className="whitespace-nowrap" title="Check-ins and notes are saved on this device and sync when you're back online.">
          Offline — changes will sync
          {queued > 0 && <b className="nums"> · {queued} waiting</b>}
        </span>
      </>
    )
  } else if (syncing > 0) {
    key = 'sync'
    content = (
      <>
        <RefreshCw size={14} className="animate-spin" /> Syncing {syncing} {syncing === 1 ? 'change' : 'changes'}…
      </>
    )
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(10px,env(safe-area-inset-top))] z-[200] flex justify-center px-4" role="status" aria-live="polite">
      <AnimatePresence>
        {content && (
          <motion.div
            key={key}
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="flex max-w-[26rem] items-center gap-2 rounded-full border px-3.5 py-1.5 text-[0.75rem] text-ink shadow-lg [&>svg]:flex-none"
            style={{ background: 'var(--surface)', borderColor: 'var(--line)', boxShadow: 'var(--shadow)' }}
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
