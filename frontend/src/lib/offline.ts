// Offline support.
//
// - The query cache is saved to localStorage, so the app opens with your last
//   data even with no connection (the service worker already caches the app).
// - Some writes work offline: a day's count (Today card / heatmap), a day's
//   note and a day's mood. They pause while offline, are saved with the cache, survive a
//   reload, and are sent in order when back online. They carry everything
//   they need in their variables, and their "how to send" lives here (not in
//   a component), so a resumed write needs no screen to be open.
// - Everything else needs a connection: `requireOnline()` refuses it up front
//   with a clear message instead of failing later.

import { onlineManager, type QueryClient } from '@tanstack/react-query'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import { ApiError, api } from '../api/client'

export const offlineKeys = {
  count: ['set-count'] as const,
  dayCount: ['set-day-count'] as const,
  note: ['set-note'] as const,
  mood: ['set-mood'] as const,
}

export interface CountVars {
  habitId: string
  date: string
  count: number
}
export interface NoteVars {
  habitId: string
  date: string
  text: string
  /** The note this device showed for that day when writing ("" = none). If the
   *  server has another one by then, it keeps both. (Absent on writes queued
   *  by an older version of the app.) */
  replaces?: string
}

export interface MoodVars {
  date: string
  mood: number | null
}

/** Fired after a successful sign-in (see features/auth). */
export const SIGNED_IN_EVENT = 'eos:signed-in'

function waitForSignIn(): Promise<void> {
  return new Promise((resolve) => window.addEventListener(SIGNED_IN_EVENT, () => resolve(), { once: true }))
}

/** Send, but if the session has expired (401) hold the write until the user
 *  signs in again, then send it — never drop it. The write stays pending, so
 *  it's also saved across a reload (see `persister`). */
export async function untilSignedIn<T>(send: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await send()
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) throw e
      await waitForSignIn()
    }
  }
}

export const sendCount = ({ habitId, date, count }: CountVars) =>
  untilSignedIn(() => api.setCompletion(habitId, date, count))
export const sendNote = ({ habitId, date, text, replaces }: NoteVars) =>
  untilSignedIn(() => api.setNote(habitId, date, text, replaces))

export const sendMood = ({ date, mood }: MoodVars) => untilSignedIn(() => api.setMood(date, mood))

/** Keep retrying a queued write on *network* failures (flaky signal while the
 *  device still claims to be online) instead of dropping it; a real answer
 *  from the server (ApiError, e.g. 422) is final. */
export const offlineRetry = {
  retry: (failures: number, error: unknown) => !(error instanceof ApiError) && failures < 30,
  retryDelay: (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt),
}

/** So paused writes restored from storage know how to send themselves. */
export function registerOfflineMutations(qc: QueryClient) {
  const refresh = () => qc.invalidateQueries()
  const base = { networkMode: 'online' as const, onSettled: refresh, ...offlineRetry }
  qc.setMutationDefaults(offlineKeys.count, { mutationFn: sendCount, ...base })
  qc.setMutationDefaults(offlineKeys.dayCount, { mutationFn: sendCount, ...base })
  qc.setMutationDefaults(offlineKeys.note, { mutationFn: sendNote, ...base })
  qc.setMutationDefaults(offlineKeys.mood, { mutationFn: sendMood, ...base })
}

/** Follow the browser's real state (`navigator.onLine`), not TanStack's
 *  defaults, which are wrong in two ways:
 *  - it assumes "online" until it sees an `offline` event, so after a reload
 *    with no connection it would fire queued writes into the void;
 *  - it trusts every `online` event at once, but a connection can blink on for
 *    a few ms (seen in Chromium as an offline page unloads) — that sent a
 *    queued write from a page that was about to disappear. So "online" has to
 *    hold for a moment before we believe it; "offline" counts right away. */
export const ONLINE_SETTLE_MS = 300

export function syncOnlineState() {
  if (typeof navigator === 'undefined' || !('onLine' in navigator)) return
  onlineManager.setEventListener((setOnline) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const online = () => {
      clearTimeout(timer)
      timer = setTimeout(() => setOnline(navigator.onLine), ONLINE_SETTLE_MS)
    }
    const offline = () => {
      clearTimeout(timer)
      setOnline(false)
    }
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  })
  onlineManager.setOnline(navigator.onLine)
}

/** Offline, and this data was never saved on this device: we don't know what's
 *  there, so a screen must say that — not "nothing yet". (The query is neither
 *  loading nor failed; it's waiting, and loads by itself once back online.) */
export function isWaitingForConnection(q: { data: unknown; fetchStatus: string }): boolean {
  return q.data === undefined && q.fetchStatus === 'paused'
}

// localStorage can throw (private mode, blocked site data, quota) — then we
// simply don't persist.
const safeStorage: Storage | undefined = (() => {
  try {
    const k = '__eos_probe__'
    window.localStorage.setItem(k, '1')
    window.localStorage.removeItem(k)
    return {
      ...window.localStorage,
      getItem: (key: string) => {
        try {
          return window.localStorage.getItem(key)
        } catch {
          return null
        }
      },
      setItem: (key: string, value: string) => {
        try {
          window.localStorage.setItem(key, value)
        } catch {
          /* quota/blocked — skip */
        }
      },
      removeItem: (key: string) => {
        try {
          window.localStorage.removeItem(key)
        } catch {
          /* ignore */
        }
      },
    } as Storage
  } catch {
    return undefined
  }
})()

const basePersister = createSyncStoragePersister({ storage: safeStorage, key: 'eos-cache' })

/** Pending writes are saved — paused ones (offline) *and* ones still being
 *  sent or held for sign-in — and come back paused, so they resume after a
 *  reload. (They're idempotent "set to" writes, so a repeat is harmless.) */
export const shouldSaveMutation = (m: { state: { status: string } }) => m.state.status === 'pending'

type Persisted = Awaited<ReturnType<typeof basePersister.restoreClient>>

export function markRestoredWritesPaused(saved: Persisted): Persisted {
  if (!saved) return saved
  const mutations = saved.clientState.mutations.map((m) =>
    m.state.status === 'pending' ? { ...m, state: { ...m.state, isPaused: true } } : m,
  )
  return { ...saved, clientState: { ...saved.clientState, mutations } }
}

export const persister = {
  ...basePersister,
  restoreClient: async () => markRestoredWritesPaused(await basePersister.restoreClient()),
}

/** Bump when cached data shapes change, so old caches are dropped. */
export const CACHE_BUSTER = 'v1'

/** Refuse an online-only action while offline; tells the banner to explain. */
export function requireOnline(): boolean {
  if (onlineManager.isOnline()) return true
  window.dispatchEvent(new CustomEvent('eos:needs-online'))
  return false
}
