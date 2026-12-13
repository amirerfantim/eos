// Quick check-in (`/?quick`, the app icon's shortcut): big tiles for today's
// habits; tap to log; works offline and behind sign-in; one tap to the full app.
import { createHabit, day, EMAIL, listHabits, PASSWORD } from './api'
import { expect, scan, test } from './fixtures'
import type { Page } from '@playwright/test'

const tile = (page: Page, name: string) => page.locator(`main li[data-habit="${name}"]`)
type H = { id: string; name: string; count_today: number; done_today: boolean }
const find = async (ctx: Parameters<typeof listHabits>[0], name: string) =>
  (await listHabits(ctx)).find((h) => h.name === name) as unknown as H

test('tap tiles to log today; open the full app', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Floss', startedOn: day(-3) })
  await createHabit(ctx, { name: 'Water', target: 5, unit: 'glasses', startedOn: day(-3) })
  await page.goto('/?quick')
  await expect(page.getByRole('heading', { name: 'Check in' })).toBeVisible()
  await expect(page.getByText(/0 of 2 lit/)).toBeVisible()

  await tile(page, 'Floss').getByRole('button', { name: /^Floss not done/ }).click()
  await expect(tile(page, 'Floss').getByRole('button', { name: /^Floss done/ })).toBeVisible()
  const water = tile(page, 'Water').getByRole('button', { name: /^Water \d/ })
  await water.click()
  await water.click()
  await expect(tile(page, 'Water')).toContainText('2/5 glasses')
  await tile(page, 'Water').getByRole('button', { name: 'One less' }).click()
  await expect(tile(page, 'Water')).toContainText('1/5 glasses')
  await expect(page.getByText(/1 of 2 lit/)).toBeVisible()
  await expect.poll(async () => (await find(ctx, 'Water')).count_today).toBe(1)
  expect((await find(ctx, 'Floss')).done_today).toBe(true)

  // A done yes/no habit toggles back.
  await tile(page, 'Floss').getByRole('button', { name: /^Floss done/ }).click()
  await expect.poll(async () => (await find(ctx, 'Floss')).done_today).toBe(false)

  await page.getByRole('button', { name: 'Open full app' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('main li[data-habit="Water"]')).toContainText('1/5')
  await expect(page.getByRole('heading', { name: 'Check in' })).toHaveCount(0)
})

test.describe('signed out', () => {
  test.use({ signedIn: false })
  test('asks to sign in first, then shows the check-in', async ({ page, ctx }) => {
    await createHabit(ctx, { name: 'Floss' })
    await page.goto('/?quick')
    await page.getByLabel('Email').fill(EMAIL)
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('heading', { name: 'Check in' })).toBeVisible()
    await expect(tile(page, 'Floss')).toBeVisible()
  })
})

test('works offline, and the tap syncs later', async ({ page, ctx, context }) => {
  await createHabit(ctx, { name: 'Floss' })
  await page.goto('/?quick')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(tile(page, 'Floss')).toBeVisible()
  await page.waitForTimeout(1200) // cache saved
  await context.setOffline(true)
  await page.reload() // the app shell + data come from the device
  await tile(page, 'Floss').getByRole('button', { name: /^Floss not done/ }).click()
  await expect(tile(page, 'Floss').getByRole('button', { name: /^Floss done/ })).toBeVisible()
  expect((await find(ctx, 'Floss')).done_today).toBe(false)
  await context.setOffline(false)
  await expect.poll(async () => (await find(ctx, 'Floss')).done_today).toBe(true)
})

test('offline with nothing saved says so, not "No habits yet"', async ({ page, ctx, context }) => {
  await createHabit(ctx, { name: 'Floss' })
  await page.goto('/?quick')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect(tile(page, 'Floss')).toBeVisible()
  await page.waitForTimeout(1200) // cache saved
  await context.setOffline(true)
  // Drop only the habit lists from the saved copy (e.g. opened on a new day),
  // at the last moment so the page can't save them again.
  await page.addInitScript(() => {
    const c = JSON.parse(localStorage.getItem('eos-cache') ?? 'null')
    if (!c || navigator.onLine) return
    c.clientState.queries = c.clientState.queries.filter((q: { queryKey: string[] }) => q.queryKey[0] !== 'habits')
    localStorage.setItem('eos-cache', JSON.stringify(c))
  })
  await page.reload()
  await expect(page.getByText('Today’s habits load when you’re back online')).toBeVisible()
  await expect(page.getByText('No habits yet')).toHaveCount(0)
  await context.setOffline(false)
  await expect(tile(page, 'Floss')).toBeVisible()
})

test('the installed app offers it as an icon shortcut', async ({ page }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifest = await (await page.request.get(href!)).json()
  expect(manifest.shortcuts).toEqual([expect.objectContaining({ name: 'Quick check-in', url: '/?quick' })])
})

for (const theme of ['dark', 'light'] as const) {
  test(`no serious accessibility problems (${theme})`, async ({ page, ctx }) => {
    const w = await createHabit(ctx, { name: 'Water', target: 5, unit: 'glasses' })
    const f = await createHabit(ctx, { name: 'Floss' })
    await ctx.put(`habits/${f}/completions/${day(0)}`, { data: { count: 1 } })
    await createHabit(ctx, { name: 'Long unit', target: 9, unit: 'servings of greens' })
    await createHabit(ctx, { name: 'Gym', days: [((new Date(`${day(0)}T12:00:00`).getDay() + 5) % 7)] })
    await ctx.put(`habits/${w}/completions/${day(0)}`, { data: { count: 2 } })
    await page.addInitScript((t) => localStorage.setItem('eos-theme', t), theme)
    await page.goto('/?quick')
    await expect(tile(page, 'Water')).toContainText('2/5')
    await scan(page, 'Quick check-in')
  })
}
