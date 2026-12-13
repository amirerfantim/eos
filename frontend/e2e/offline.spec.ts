// Offline: the app opens from cache, check-ins and notes made offline wait in
// a saved queue (even across a reload) and sync when back online; online-only
// actions are refused with a clear message.
import { createHabit, day, getNotes, listHabits, setNote } from './api'
import { card, expect, test } from './fixtures'
import type { Page } from '@playwright/test'

const banner = (page: Page) => page.getByRole('status').filter({ hasText: /Offline|Syncing|needs a connection/ })

async function loadAndCache(page: Page) {
  await page.goto('/')
  // The service worker has to be ready before going offline, or a reload
  // can't load the app shell.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload() // now controlled by the SW
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  // The data has loaded (and is cached) before the test goes offline.
  await expect(page.locator('main li[data-habit]').first()).toBeVisible()
}

test('a check-in made offline survives a reload and syncs when back online', async ({ page, ctx, context }) => {
  const id = await createHabit(ctx, { name: 'Walk' })
  await loadAndCache(page)
  await expect(card(page, 'Walk')).toBeVisible()

  await context.setOffline(true)
  await expect(banner(page)).toContainText('Offline')
  await card(page, 'Walk').getByRole('button', { name: 'Mark done' }).click()
  await expect(card(page, 'Walk').getByRole('button', { name: 'Mark not done' })).toBeVisible()
  await expect(banner(page)).toContainText('1 waiting')
  expect((await listHabits(ctx)).find((h) => h.id === id)?.done_today).toBe(false)

  // Reload while still offline: app + data + the queued change all come back.
  await page.waitForTimeout(1200) // let the cache save (throttled)
  await page.reload()
  await expect(card(page, 'Walk')).toBeVisible()
  await expect(card(page, 'Walk').getByRole('button', { name: 'Mark not done' })).toBeVisible()
  await expect(banner(page)).toContainText('1 waiting')
  expect((await listHabits(ctx)).find((h) => h.id === id)?.done_today).toBe(false)

  await context.setOffline(false)
  await expect.poll(async () => (await listHabits(ctx)).find((h) => h.id === id)?.done_today).toBe(true)
  await expect(banner(page)).toHaveCount(0, { timeout: 10_000 })
  await expect(card(page, 'Walk').getByRole('button', { name: 'Mark not done' })).toBeVisible()
})

test('a note and a count written offline both sync, in order', async ({ page, ctx, context }) => {
  const id = await createHabit(ctx, { name: 'Read', target: 5, startedOn: day(-3) })
  await loadAndCache(page)
  await context.setOffline(true)
  const c = card(page, 'Read')
  for (let i = 0; i < 3; i++) await c.getByRole('button', { name: 'One more' }).click()
  await expect(c).toContainText('3/5')
  await c.getByRole('button', { name: 'Read details' }).click()
  const notes = page.getByRole('region', { name: 'Notes' })
  await notes.getByRole('button', { name: 'Add note' }).click()
  await notes.getByRole('textbox', { name: 'Note text' }).fill('on the train')
  await notes.getByRole('button', { name: 'Save' }).click()
  await expect(notes.getByRole('button', { name: /on the train/ })).toBeVisible()
  expect(await getNotes(ctx, id)).toEqual([])

  await context.setOffline(false)
  await expect.poll(async () => (await listHabits(ctx))[0]?.count_today).toBe(3)
  await expect.poll(() => getNotes(ctx, id)).toEqual([{ date: day(0), text: 'on the train' }])
})

test('a note written offline never overwrites one this device had not loaded', async ({ page, ctx, context }) => {
  const id = await createHabit(ctx, { name: 'Run', startedOn: day(-3) })
  await setNote(ctx, id, day(0), 'from my laptop')
  await loadAndCache(page)
  await context.setOffline(true)
  await card(page, 'Run').getByRole('button', { name: 'Run details' }).click()
  const notes = page.getByRole('region', { name: 'Notes' })
  await notes.getByRole('button', { name: 'Add note' }).click()
  await expect(notes.getByText('this one is added below it')).toBeVisible()
  await notes.getByRole('textbox', { name: 'Note text' }).fill('on the train')
  await notes.getByRole('button', { name: 'Save' }).click()
  // Edit it again, still offline, and reload: both writes wait in the queue.
  await notes.getByRole('button', { name: /on the train/ }).click()
  await notes.getByRole('textbox', { name: 'Note text' }).fill('on the train, 5 km')
  await notes.getByRole('button', { name: 'Save' }).click()
  await expect(banner(page)).toContainText('2 waiting')
  await page.waitForTimeout(1200) // let the cache save (throttled)
  await page.reload()
  await expect(banner(page)).toContainText('2 waiting')

  await context.setOffline(false)
  await expect.poll(() => getNotes(ctx, id)).toEqual([{ date: day(0), text: 'from my laptop\n\non the train, 5 km' }])
  await card(page, 'Run').getByRole('button', { name: 'Run details' }).click()
  await expect(notes.getByRole('button', { name: /from my laptop/ })).toContainText('on the train, 5 km')
})

test('a stray "online" event while still offline sends nothing', async ({ page, ctx, context }) => {
  await createHabit(ctx, { name: 'Walk' })
  await loadAndCache(page)
  await context.setOffline(true)
  await card(page, 'Walk').getByRole('button', { name: 'Mark done' }).click()
  await expect(banner(page)).toContainText('1 waiting')
  const sent: string[] = []
  page.on('request', (r) => r.method() === 'PUT' && sent.push(r.url()))
  // Chromium fires one like this as an offline page reloads.
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.waitForTimeout(800) // longer than the app's settle time
  expect(sent).toEqual([])
  await expect(banner(page)).toContainText('1 waiting')
})

test('offline, data not on this device says so, then loads by itself', async ({ page, ctx, context }) => {
  const id = await createHabit(ctx, { name: 'Read', target: 5, startedOn: day(-3) })
  await ctx.put(`habits/${id}/completions/${day(-1)}`, { data: { count: 4 } })
  await loadAndCache(page)
  await context.setOffline(true)

  // A day never opened here.
  await page.getByRole('tablist', { name: 'Pick a day' }).getByRole('tab').nth(-2).click()
  await expect(page.getByText('this day isn’t saved on this device')).toBeVisible()
  await expect(page.getByText('No habits yet')).toHaveCount(0)
  await expect(page.getByRole('tablist', { name: 'Pick a day' })).toBeVisible() // can still pick another

  // Statistics.
  await page.getByRole('button', { name: 'Statistics' }).click()
  await expect(page.getByText('Statistics load when you’re back online')).toBeVisible()
  await page.getByRole('dialog', { name: 'Statistics' }).getByRole('button', { name: 'Back' }).click()

  // A habit's history: not editable blind (an edit would overwrite the real 4).
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await card(page, 'Read').getByRole('button', { name: 'Read details' }).click()
  const detail = page.getByRole('dialog', { name: 'Read' })
  await expect(detail.getByText('history loads when you’re back online')).toBeVisible()
  await expect(detail.getByText('Notes load when you’re back online')).toBeVisible()
  await expect(detail.getByText('Read-only')).toBeVisible()

  // Back online: everything fills in without a reload.
  await context.setOffline(false)
  await expect(detail.getByText('Tap a day to edit')).toBeVisible()
  await expect(detail.getByText('No notes yet')).toBeVisible()
  await expect(detail.getByText('history loads when')).toHaveCount(0)
})

test('online-only actions are refused offline, with a message', async ({ page, ctx, context }) => {
  await createHabit(ctx, { name: 'Keep' })
  await loadAndCache(page)
  await context.setOffline(true)
  await page.getByRole('button', { name: /New habit/ }).first().click()
  await page.getByPlaceholder('Habit name').fill('Nope')
  await page.getByRole('button', { name: 'Create habit' }).click()
  await expect(banner(page)).toContainText('needs a connection')
  await expect(page.getByRole('dialog', { name: 'New habit' })).toBeVisible() // kept open, nothing lost
  await context.setOffline(false)
  expect((await listHabits(ctx)).map((h) => h.name)).toEqual(['Keep'])
})

test('a flaky network (send fails while "online") retries instead of losing the check-in', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Swim' })
  await page.goto('/')
  let failures = 0
  await page.route('**/api/v1/habits/*/completions/*', async (route) => {
    if (route.request().method() === 'PUT' && failures < 2) {
      failures++
      return route.abort('internetdisconnected')
    }
    return route.continue()
  })
  await card(page, 'Swim').getByRole('button', { name: 'Mark done' }).click()
  await expect.poll(async () => (await listHabits(ctx)).find((h) => h.id === id)?.done_today, { timeout: 15_000 }).toBe(true)
  expect(failures).toBe(2)
  await expect(card(page, 'Swim').getByRole('button', { name: 'Mark not done' })).toBeVisible()
})
