// Streak milestones: reaching 7 / 30 / 100 / 365 days (4 / 12 / 26 / 52 weeks)
// throws a small party once, and the habit page shows the medals.
import { createHabit, day, setCount } from './api'
import { card, expect, scan, test } from './fixtures'
import type { APIRequestContext, Page } from '@playwright/test'

const party = (page: Page) => page.getByTestId('celebration')

/** A habit done on each of the `n` days before today. */
async function streak(ctx: APIRequestContext, name: string, n: number, extra = {}) {
  const id = await createHabit(ctx, { name, startedOn: day(-n), ...extra })
  const target = (extra as { target?: number }).target ?? 1
  for (let i = 1; i <= n; i++) await setCount(ctx, id, day(-i), target)
  return id
}

test('the 7th day gets a party, once', async ({ page, ctx }) => {
  await streak(ctx, 'Read', 6)
  await page.goto('/')
  await card(page, 'Read').getByRole('button', { name: 'Mark done' }).click()
  await expect(party(page)).toContainText('7 days in a row')
  await expect(party(page)).toContainText('Read')
  await party(page).getByRole('button', { name: 'Close' }).click()
  await expect(party(page)).toHaveCount(0)

  // Un-doing and re-doing isn't news — not even after a reload.
  await card(page, 'Read').getByRole('button', { name: 'Mark not done' }).click()
  await card(page, 'Read').getByRole('button', { name: 'Mark done' }).click()
  await expect(card(page, 'Read')).toContainText('7 days')
  await page.waitForTimeout(400)
  await expect(party(page)).toHaveCount(0)

  await card(page, 'Read').getByRole('button', { name: 'Read details' }).click()
  const medals = page.getByRole('region', { name: 'Milestones' })
  await expect(medals).toContainText('7 days: earned')
  await expect(medals).toContainText('30 days: not yet')
  await expect(medals).toContainText('23 days to 30')
})

test('a counted goal parties on the last +, not before', async ({ page, ctx }) => {
  await streak(ctx, 'Water', 6, { target: 2 })
  await page.goto('/')
  const plus = card(page, 'Water').getByRole('button', { name: 'One more' })
  await plus.click()
  await expect(card(page, 'Water')).toContainText('1/2')
  await page.waitForTimeout(300)
  await expect(party(page)).toHaveCount(0)
  await plus.click()
  await expect(party(page)).toContainText('7 days in a row')
})

test('never blocks the page, and leaves by itself', async ({ page, ctx }) => {
  await streak(ctx, 'Read', 6)
  for (const name of ['A', 'B', 'C', 'D', 'E']) await createHabit(ctx, { name })
  await page.goto('/')
  await card(page, 'Read').getByRole('button', { name: 'Mark done' }).click()
  await expect(party(page)).toBeVisible()
  await card(page, 'E').getByRole('button', { name: 'Mark done' }).click()
  await expect(card(page, 'E').getByRole('button', { name: 'Mark not done' })).toBeVisible()
  await expect(party(page)).toHaveCount(0, { timeout: 9000 })
})

test('no party for a paused day or an ordinary one', async ({ page, ctx }) => {
  const away = await streak(ctx, 'Away', 6)
  await ctx.post(`habits/${away}/pause`, { data: { until: day(2) } })
  await streak(ctx, 'Plain', 3)
  await page.goto('/')
  for (const name of ['Away', 'Plain']) {
    await card(page, name).getByRole('button', { name: 'Mark done' }).click()
    await expect(card(page, name).getByRole('button', { name: 'Mark not done' })).toBeVisible()
  }
  await page.waitForTimeout(400)
  await expect(party(page)).toHaveCount(0)
})

test('quick check-in celebrates too', async ({ page, ctx }) => {
  await streak(ctx, 'Read', 6)
  await page.goto('/?quick')
  await page.getByRole('button', { name: /Read/ }).click()
  await expect(party(page)).toContainText('7 days in a row')
})

for (const theme of ['dark', 'light'] as const) {
  test(`no serious accessibility problems (${theme})`, async ({ page, ctx }) => {
    await streak(ctx, 'Read', 6)
    await page.addInitScript((t) => localStorage.setItem('eos-theme', t), theme)
    await page.goto('/')
    await card(page, 'Read').getByRole('button', { name: 'Mark done' }).click()
    await expect(party(page)).toBeVisible()
    await page.waitForTimeout(1800)
    await scan(page, 'Celebration')
    await card(page, 'Read').getByRole('button', { name: 'Read details' }).press('Enter')
    await expect(page.getByRole('region', { name: 'Milestones' })).toBeVisible()
    await scan(page, 'Habit page with medals')
  })
}
