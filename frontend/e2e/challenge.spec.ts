// Challenges: a habit with a finish line. Set one up in the form, see the days
// left, and choose what happens when it's over.
import { createHabit, day, listArchived, listHabits } from './api'
import { card, drawer, expect, expectNoHorizontalScroll, openDrawer, ring, scan, test } from './fixtures'
import type { APIRequestContext, Page } from '@playwright/test'

const form = (page: Page, name: 'New habit' | 'Edit habit') => page.getByRole('dialog', { name })
const chips = (page: Page, name: 'New habit' | 'Edit habit') => form(page, name).getByRole('group', { name: 'Challenge' })
type H = { name: string; challenge: { start: string; end: string } | null; pauses: unknown[]; current_streak: number }
const find = async (ctx: APIRequestContext, name: string) =>
  (await listHabits(ctx)).find((h) => h.name === name) as unknown as H

/** A challenge with past dates (the API only starts them today, so: a backup). */
async function past(ctx: APIRequestContext, name: string, start: number, end: number, done: number[], extra = {}) {
  const r = await ctx.post('backup/import', {
    data: {
      format: 'eos-backup', version: 1,
      habits: [{
        name, icon: '🍬', color: '#fb7185', started_on: day(start), challenge: { start: day(start), end: day(end) },
        completions: done.map((d) => ({ date: day(d), count: 1 })), ...extra,
      }],
    },
  })
  expect(r.ok(), await r.text()).toBe(true)
}

test('set up a 30-day challenge, then change and end it', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Other' })
  await page.goto('/')
  await page.getByRole('button', { name: 'New habit' }).click()
  await form(page, 'New habit').getByPlaceholder('Habit name').fill('No sugar')
  await chips(page, 'New habit').getByRole('button', { name: '30 days' }).click()
  await expect(form(page, 'New habit')).toContainText('Starts today, last day')
  await form(page, 'New habit').getByRole('button', { name: 'Create habit' }).click()
  await expect(card(page, 'No sugar')).toContainText('29 days left')
  expect((await find(ctx, 'No sugar')).challenge).toMatchObject({ start: day(0), end: day(29) })

  await card(page, 'No sugar').getByRole('button', { name: 'Mark done' }).click()
  await expect(card(page, 'No sugar')).toContainText('1 day· 29 days left')
  await card(page, 'No sugar').getByRole('button', { name: 'No sugar details' }).click()
  const panel = page.getByRole('region', { name: 'Challenge' })
  await expect(panel).toContainText('Day 1 of 30')
  await expect(panel).toContainText('1 of 1 day done')
  await page.getByRole('button', { name: 'Edit habit' }).click()

  // Saving something else leaves the challenge alone.
  await expect(chips(page, 'Edit habit').getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true')
  await form(page, 'Edit habit').getByPlaceholder('Habit name').fill('No sweets')
  await form(page, 'Edit habit').getByRole('button', { name: 'Save changes' }).click()
  await expect(card(page, 'No sweets')).toContainText('29 days left')

  const edit = async () => {
    await card(page, 'No sweets').getByRole('button', { name: 'No sweets details' }).click()
    await page.getByRole('button', { name: 'Edit habit' }).click()
  }
  await edit()
  await form(page, 'Edit habit').getByLabel('Challenge until').fill(day(1))
  await form(page, 'Edit habit').getByRole('button', { name: 'Save changes' }).click()
  await expect(card(page, 'No sweets')).toContainText('1 day left')
  await edit()
  await chips(page, 'Edit habit').getByRole('button', { name: 'No end' }).click()
  await form(page, 'Edit habit').getByRole('button', { name: 'Save changes' }).click()
  await expect(card(page, 'No sweets')).not.toContainText('left')
  expect((await find(ctx, 'No sweets')).challenge).toBeNull()
})

test('weekly goals have no challenge', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /habit/i }).first().click()
  await expect(chips(page, 'New habit')).toBeVisible()
  await form(page, 'New habit').getByRole('button', { name: 'per week' }).click()
  await expect(chips(page, 'New habit')).toHaveCount(0)
})

test('the last day gets a party', async ({ page, ctx }) => {
  await past(ctx, 'No sugar', -4, 0, [-4, -3, -1])
  await page.goto('/')
  await expect(card(page, 'No sugar')).toContainText('last day')
  await card(page, 'No sugar').getByRole('button', { name: 'Mark done' }).click()
  await expect(page.getByTestId('celebration')).toContainText('You reached the finish')
  await expect(page.getByTestId('celebration')).toContainText('5days')
})

test('over: nothing is due, and "Keep going" keeps the streak', async ({ page, ctx }) => {
  await past(ctx, 'No sugar', -8, -4, [-7, -6, -5, -4])
  await createHabit(ctx, { name: 'Walk' })
  await page.goto('/')
  const c = card(page, 'No sugar')
  await expect(c).toContainText('challenge over · 4 of 5 days')
  await expect(c.getByRole('button', { name: 'Mark done' })).toHaveCount(0)
  // The ring is about the other habit only.
  await card(page, 'Walk').getByRole('button', { name: 'Mark done' }).click()
  await expect(ring(page)).toHaveText('100%')
  await c.getByText('4 of 5 days').click() // a tap logs nothing
  await expect(ring(page)).toHaveText('100%')

  await c.getByRole('button', { name: 'Keep going' }).click()
  await expect(c).toContainText('4 days')
  await expect(ring(page)).toHaveText('50%')
  const h = await find(ctx, 'No sugar')
  expect(h.challenge).toBeNull()
  expect(h.pauses).toEqual([{ start: day(-3), end: day(-1) }])
  await c.getByRole('button', { name: 'Mark done' }).click()
  await expect(c).toContainText('5 days')
})

test('over: "Finish" archives it with its result, Undo asks again', async ({ page, ctx }) => {
  await past(ctx, 'No sugar', -8, -4, [-7, -6, -5, -4])
  await createHabit(ctx, { name: 'Walk' })
  await page.goto('/')
  await card(page, 'No sugar').getByRole('button', { name: 'Finish' }).click()
  await expect(card(page, 'No sugar')).toHaveCount(0)
  await expect.poll(async () => (await listArchived(ctx)).length).toBe(1)
  const archived = (await listArchived(ctx))[0] as unknown as { archived_at: string }
  expect(archived.archived_at.slice(0, 10)).toBe(day(-3))
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(card(page, 'No sugar')).toContainText('challenge over')

  await card(page, 'No sugar').getByRole('button', { name: 'No sugar details' }).click()
  const panel = page.getByRole('region', { name: 'Challenge' })
  await expect(panel).toContainText('4 of 5 days done')
  await panel.getByRole('button', { name: 'Finish' }).click()
  await expect(card(page, 'No sugar')).toHaveCount(0)
  await page.getByRole('button', { name: /Archived/ }).click()
  await page.getByRole('dialog', { name: /Archived/ }).getByText('No sugar').click()
  await expect(panel).toContainText('Challenge over')
  await expect(panel.getByRole('button')).toHaveCount(0)
})

test('over since yesterday: nothing to skip or unskip', async ({ page, ctx }) => {
  await past(ctx, 'No sugar', -5, -1, [-5, -4, -3, -2, -1])
  await page.goto('/')
  await expect(card(page, 'No sugar')).toContainText('challenge over · 5 of 5 days')
  await openDrawer(page, 'No sugar')
  await expect(drawer(page, 'No sugar').getByRole('button', { name: /skip/i })).toHaveCount(0)
})

test('quick check-in leaves a finished challenge out', async ({ page, ctx }) => {
  await past(ctx, 'No sugar', -8, -4, [-7])
  await createHabit(ctx, { name: 'Walk' })
  await page.goto('/?quick')
  await expect(page.locator('li[data-habit="Walk"]')).toBeVisible()
  await expect(page.locator('li[data-habit="No sugar"]')).toHaveCount(0)
})

for (const theme of ['dark', 'light'] as const) {
  test(`fits a small phone, no accessibility problems (${theme})`, async ({ page, ctx }) => {
    await page.setViewportSize({ width: 360, height: 780 })
    await past(ctx, 'No sugar at all, not even a little', -8, -4, [-7, -6])
    await past(ctx, 'Drink more water', -3, 26, [-3, -2], { target: 8, unit: 'glasses' })
    await page.addInitScript((t) => localStorage.setItem('eos-theme', t), theme)
    await page.goto('/')
    await expect(card(page, 'Drink more water')).toContainText('26 days left')
    await expectNoHorizontalScroll(page)
    await scan(page, 'Today with challenges')
    await card(page, 'Drink more water').getByRole('button', { name: /details/ }).click()
    await expect(page.getByRole('region', { name: 'Challenge' })).toBeVisible()
    await scan(page, 'Habit page with a challenge')
    await page.getByRole('button', { name: 'Edit habit' }).click()
    await chips(page, 'Edit habit').scrollIntoViewIfNeeded()
    await expectNoHorizontalScroll(page)
  })
}
