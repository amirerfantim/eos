// Thin typed fetch wrapper around the Eos REST API.
// Base URL comes from VITE_API_URL; in dev it defaults to '/api/v1', which the
// Vite dev server proxies to the backend (see vite.config.ts).

import type {
  AppSettings,
  Account,
  DayCount,
  DayMood,
  DayNote,
  DaySummary,
  Habit,
  HabitCreate,
  HabitUpdate,
  ImportResult,
  MoodInsights,
  StatsOverview,
  WeekReview,
} from './types'

const BASE = import.meta.env.VITE_API_URL ?? '/api/v1'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// Every write carries this header: the server refuses writes without it, so a
// page on another site can't forge one with the sign-in cookie (CSRF guard).
const HEADERS = { 'Content-Type': 'application/json', 'X-Eos-Client': '1' }

/** Fired when the server says the session is gone (expired, signed out
 *  elsewhere) — the app then shows the sign-in screen. */
export const SIGNED_OUT_EVENT = 'eos:signed-out'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: HEADERS,
    // Send the session cookie (also when the API lives on another origin).
    credentials: 'include',
    ...init,
  })
  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT))
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    let message = body || res.statusText
    // FastAPI error responses are `{"detail": "..."}` — surface that text, not
    // the raw JSON, so a form can show it directly to the user.
    try {
      const parsed = JSON.parse(body) as { detail?: unknown }
      if (typeof parsed.detail === 'string') message = parsed.detail
    } catch {
      // not JSON — fall back to the raw body/status text above
    }
    throw new ApiError(res.status, message)
  }
  // 204 No Content
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export const api = {
  /** The signed-in account, or null when not signed in. */
  me: async (): Promise<Account | null> => {
    try {
      return await request<Account>('/auth/me')
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null
      throw e
    }
  },

  login: (email: string, password: string) =>
    request<Account>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),

  logout: () => request<void>('/auth/logout', { method: 'POST' }),

  /** Other devices are signed out; this one stays. */
  changePassword: (current_password: string, new_password: string) =>
    request<void>('/auth/password', { method: 'POST', body: JSON.stringify({ current_password, new_password }) }),

  /** List habits with stats. `on` (YYYY-MM-DD) time-travels to a past day. */
  listHabits: (on?: string) =>
    request<Habit[]>(`/habits${on ? `?on=${on}` : ''}`),

  /** Per-day completion tallies over [from, to] — powers the date strip rings. */
  listDaySummaries: (from: string, to: string) =>
    request<DaySummary[]>(`/habits/summary?from=${from}&to=${to}`),

  createHabit: (data: HabitCreate) =>
    request<Habit>('/habits', { method: 'POST', body: JSON.stringify(data) }),

  updateHabit: (id: string, data: HabitUpdate) =>
    request<Habit>(`/habits/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  /** Archived habits, most recently archived first (stats as of today). */
  listArchived: () => request<Habit[]>('/habits/archived'),

  /** Archive from today on — hidden from the list, history kept. */
  archiveHabit: (id: string) => request<Habit>(`/habits/${id}/archive`, { method: 'POST' }),

  /** Pause from today through `until` (inclusive); already paused → new end. */
  pauseHabit: (id: string, until: string) =>
    request<Habit>(`/habits/${id}/pause`, { method: 'POST', body: JSON.stringify({ until }) }),

  /** End the current pause; today counts again. */
  resumeHabit: (id: string) => request<Habit>(`/habits/${id}/resume`, { method: 'POST' }),

  /** Bring an archived habit back (to the end of the list). */
  restoreHabit: (id: string) => request<Habit>(`/habits/${id}/restore`, { method: 'POST' }),

  /** Delete forever (history too) — offered only from the archive. */
  deleteHabit: (id: string) =>
    request<void>(`/habits/${id}`, { method: 'DELETE' }),

  reorderHabits: (ids: string[]) =>
    request<Habit[]>('/habits/reorder', { method: 'PUT', body: JSON.stringify({ ids }) }),

  /** Set a day's progress count (0 clears the day). */
  setCompletion: (habitId: string, date: string, count: number) =>
    request<void>(`/habits/${habitId}/completions/${date}`, {
      method: 'PUT',
      body: JSON.stringify({ count }),
    }),

  /** Each day's progress count within [from, to], oldest first. */
  listCompletions: (habitId: string, from?: string, to?: string) => {
    const q = new URLSearchParams()
    if (from) q.set('from', from)
    if (to) q.set('to', to)
    const qs = q.toString()
    return request<DayCount[]>(`/habits/${habitId}/completions${qs ? `?${qs}` : ''}`)
  },

  /** A habit's notes, newest day first. */
  listNotes: (habitId: string, from?: string, to?: string) => {
    const q = new URLSearchParams()
    if (from) q.set('from', from)
    if (to) q.set('to', to)
    const qs = q.toString()
    return request<DayNote[]>(`/habits/${habitId}/notes${qs ? `?${qs}` : ''}`)
  },

  /** Set a day's note; empty text deletes it. `replaces`: the note seen while
   *  writing — if the server has another one, it keeps both. */
  setNote: (habitId: string, date: string, text: string, replaces?: string) =>
    request<DayNote | void>(`/habits/${habitId}/notes/${date}`, {
      method: 'PUT',
      body: JSON.stringify({ text, replaces }),
    }),

  /** Every day with a mood, oldest first. */
  listMoods: () => request<DayMood[]>('/mood'),

  /** Set a day's mood (1–5); null clears it. */
  setMood: (date: string, mood: number | null) =>
    request<void>(`/mood/${date}`, { method: 'PUT', body: JSON.stringify({ mood }) }),

  /** Average mood with and without each habit. */
  getMoodInsights: () => request<MoodInsights>('/mood/insights'),

  /** Download a backup file (JSON or CSV) as a Blob + the server's filename. */
  downloadBackup: async (kind: 'json' | 'csv') => {
    const res = await fetch(`${BASE}/backup/${kind === 'json' ? 'export' : 'export.csv'}`, { credentials: 'include' })
    if (res.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT))
    if (!res.ok) throw new ApiError(res.status, res.statusText)
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1]
    return { blob: await res.blob(), name: name ?? `eos-backup.${kind}` }
  },

  /** Add the habits from a backup (never deletes/overwrites; skips duplicates). */
  importBackup: (backup: unknown) =>
    request<ImportResult>('/backup/import', { method: 'POST', body: JSON.stringify(backup) }),

  /** Rates over time, weekdays, totals/records, and a year of day rates. */
  getStats: () => request<StatsOverview>('/stats'),

  /** One finished week (`start` = its Monday; default: the last one). */
  getWeekReview: (start?: string) => request<WeekReview>(`/review/week${start ? `?start=${start}` : ''}`),

  getSettings: () => request<AppSettings>('/settings'),

  updateSettings: (data: Partial<AppSettings>) =>
    request<AppSettings>('/settings', { method: 'PATCH', body: JSON.stringify(data) }),
}
