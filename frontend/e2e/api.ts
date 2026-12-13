// Direct API access for test setup/teardown (the UI is what's under test; the
// API just puts the database in a known state quickly).
import { request, type APIRequestContext } from '@playwright/test'

export const API = (process.env.E2E_API ?? 'http://localhost:8011') + '/api/v1'

// Safety: these tests DELETE every habit. Refuse to run against the dev app's
// backend ports so a misconfigured run can never wipe real data.
const port = new URL(API).port
if (['8000', '8010'].includes(port) && !process.env.E2E_ALLOW_ANY_PORT) {
  throw new Error(`E2E_API points at port ${port} (the dev app). Use the throwaway e2e backend (8011).`)
}

export interface HabitIn {
  name: string
  icon?: string
  color?: string
  target?: number
  period?: 'day' | 'week'
  unit?: string | null
  days?: number[]
}

// The test account (start-api.sh / CI create it).
export const EMAIL = process.env.E2E_EMAIL ?? 'e2e@eos.test'
export const PASSWORD = process.env.E2E_PASSWORD ?? 'e2e-password-123'

/** Writes must carry this header (the server's CSRF guard). */
export const CLIENT_HEADERS = { 'X-Eos-Client': '1' }

/** A signed-in API context. */
export async function api(): Promise<APIRequestContext> {
  const ctx = await request.newContext({ baseURL: API + '/', extraHTTPHeaders: CLIENT_HEADERS })
  await ok(await ctx.post('auth/login', { data: { email: EMAIL, password: PASSWORD } }))
  return ctx
}

async function ok<T>(res: import('@playwright/test').APIResponse): Promise<T> {
  if (!res.ok()) throw new Error(`${res.status()} ${res.url()}: ${await res.text()}`)
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

/** Delete every habit (active and archived) and mood, and pin the timezone. */
export async function resetAll(ctx: APIRequestContext) {
  const active = await ok<{ id: string }[]>(await ctx.get('habits'))
  const archived = await ok<{ id: string }[]>(await ctx.get('habits/archived'))
  for (const h of [...active, ...archived]) await ok(await ctx.delete(`habits/${h.id}`))
  for (const m of await ok<{ date: string }[]>(await ctx.get('mood'))) await setMood(ctx, m.date, null)
  await ok(await ctx.patch('settings', { data: { timezone: 'Europe/Berlin' } }))
}

export async function createHabit(ctx: APIRequestContext, h: HabitIn & { startedOn?: string }) {
  const body = { icon: '🧪', color: '#8b5cf6', target: 1, period: 'day', ...h }
  delete (body as { startedOn?: string }).startedOn
  const created = await ok<{ id: string }>(await ctx.post('habits', { data: body }))
  if (h.startedOn) await ok(await ctx.patch(`habits/${created.id}`, { data: { started_on: h.startedOn } }))
  return created.id
}

export async function setCount(ctx: APIRequestContext, id: string, day: string, count: number) {
  await ok(await ctx.put(`habits/${id}/completions/${day}`, { data: { count } }))
}

export async function getCounts(ctx: APIRequestContext, id: string) {
  return ok<{ date: string; count: number }[]>(await ctx.get(`habits/${id}/completions`))
}

export async function listHabits(ctx: APIRequestContext, on?: string) {
  return ok<{ id: string; name: string; count_today: number; done_today: boolean; archived_at: string | null }[]>(
    await ctx.get(on ? `habits?on=${on}` : 'habits'),
  )
}

export async function listArchived(ctx: APIRequestContext) {
  return ok<{ id: string; name: string }[]>(await ctx.get('habits/archived'))
}

/** Local YYYY-MM-DD (Europe/Berlin, the tests' timezone), `offset` days from today. */
export function day(offset = 0): string {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Berlin' }))
  now.setDate(now.getDate() + offset)
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export async function setMood(ctx: APIRequestContext, date: string, mood: number | null) {
  await ok(await ctx.put(`mood/${date}`, { data: { mood } }))
}

export async function getMoods(ctx: APIRequestContext) {
  return ok<{ date: string; mood: number }[]>(await ctx.get('mood'))
}

export async function getNotes(ctx: APIRequestContext, id: string) {
  return ok<{ date: string; text: string }[]>(await ctx.get(`habits/${id}/notes`))
}

export async function setNote(ctx: APIRequestContext, id: string, date: string, text: string) {
  await ok(await ctx.put(`habits/${id}/notes/${date}`, { data: { text } }))
}
