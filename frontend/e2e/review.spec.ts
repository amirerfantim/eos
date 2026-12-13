// Weekly review: a card on Today once a week, and a page with how the last
// finished week went. Dates are relative to the real today, so the tests build
// "last week" themselves.
import { createHabit, day, setNote } from './api'
import { expect, scan, test } from './fixtures'
import type { APIRequestContext, Page } from '@playwright/test'

/** Days from today back to the Monday of the last finished week. */
const toLastMonday = -(((new Date(`${day(0)}T12:00:00`).getDay() + 6) % 7) + 7)
const last = (weekday: number) => day(toLastMonday + weekday) // 0 = Monday
const short = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Week in review' })
const openReview = (page: Page) => page.locator('main').getByRole('button', { name: 'Week', exact: true }).click()
const log = async (ctx: APIRequestContext, id: string, days: number[], count = 1) => {
  for (const d of days) await ctx.put(`habits/${id}/completions/${last(d)}`, { data: { count } })
}

async function seed(ctx: APIRequestContext) {
  const startedOn = day(toLastMonday - 7)
  const read = await createHabit(ctx, { name: 'Read', startedOn })
  await log(ctx, read, [0, 1, 2, 3, 4, 5, 6])
  const water = await createHabit(ctx, { name: 'Water', target: 4, unit: 'glasses', startedOn })
  await log(ctx, water, [0, 2], 4)
  await log(ctx, water, [4], 2)
  const gym = await createHabit(ctx, { name: 'Gym', target: 3, period: 'week', startedOn })
  await log(ctx, gym, [1, 3, 5])
  await setNote(ctx, read, last(2), 'finished the book')
}

test('the card opens the review, then stays away', async ({ page, ctx }) => {
  await seed(ctx)
  await page.goto('/')
  await expect(page.locator('main li[data-habit="Gym"]')).toContainText('1 week') // not "1 day"
  await page.getByRole('button', { name: /Last week in review/ }).click()
  const s = sheet(page)
  await expect(s).toContainText(`${short(last(0))} – ${short(last(6))}`)

  const well = s.getByRole('list', { name: 'Went well' })
  await expect(well.getByRole('listitem')).toHaveCount(2)
  await expect(well).toContainText('7 of 7 days')
  await expect(well).toContainText('3 of 3 times this week')
  await expect(s.getByRole('list', { name: 'Needs some care' })).toContainText('2 of 7 days · missed Tue, Thu, Fri, Sat, Sun')
  await expect(s).toContainText('Read · 7 days in a row')
  await expect(s).toContainText('finished the book')
  // (7 + 2.5 + 7 for the met weekly goal) / 21 habit-days
  await expect(s).toContainText('79%')
  await expect(s).toContainText('A good week')
  await expect(s).toContainText('79 points up on the week before')

  // Week by week, stopping at both ends.
  const after = s.getByRole('button', { name: 'Week after' })
  const before = s.getByRole('button', { name: 'Week before' })
  await expect(after).toBeDisabled()
  await before.click()
  await expect(s).toContainText(`${short(day(toLastMonday - 7))} – ${short(day(toLastMonday - 1))}`)
  await expect(s).toContainText('A quiet week')
  await expect(before).toBeDisabled()
  await after.click()
  await expect(s).toContainText('A good week')

  await page.keyboard.press('Escape')
  await expect(s).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Last week in review/ })).toHaveCount(0)
  await page.reload()
  await expect(page.locator('main li[data-habit="Read"]')).toBeVisible()
  await expect(page.getByRole('button', { name: /Last week in review/ })).toHaveCount(0)
})

test('the card can be dismissed; the review stays in the footer', async ({ page, ctx }) => {
  await seed(ctx)
  await page.goto('/')
  await page.getByRole('button', { name: 'Dismiss review' }).click()
  await expect(page.getByRole('button', { name: /Last week in review/ })).toHaveCount(0)
  await expect(sheet(page)).toHaveCount(0)
  await openReview(page)
  await expect(sheet(page)).toContainText('A good week')
})

test('new habits: no card, and an honest empty review', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Fresh' })
  await page.goto('/')
  await expect(page.locator('main li[data-habit="Fresh"]')).toBeVisible()
  await expect(page.getByRole('button', { name: /Last week in review/ })).toHaveCount(0)
  await openReview(page)
  await expect(sheet(page)).toContainText('No habits were running this week.')
})

test('offline says so, and loads once back online', async ({ page, ctx, context }) => {
  await seed(ctx)
  await page.goto('/')
  await expect(page.locator('main li[data-habit="Read"]')).toBeVisible()
  await context.setOffline(true)
  await openReview(page)
  await expect(sheet(page)).toContainText('This week loads when you’re back online')
  await context.setOffline(false)
  await expect(sheet(page)).toContainText('A good week')
})

for (const theme of ['dark', 'light'] as const) {
  test(`no serious accessibility problems (${theme})`, async ({ page, ctx }) => {
    await seed(ctx)
    await page.addInitScript((t) => localStorage.setItem('eos-theme', t), theme)
    await page.goto('/')
    await expect(page.getByRole('button', { name: /Last week in review/ })).toBeVisible()
    await page.waitForTimeout(600)
    await scan(page, 'Today with the review card')
    await page.getByRole('button', { name: /Last week in review/ }).click()
    await expect(sheet(page)).toContainText('finished the book')
    await page.waitForTimeout(800)
    await scan(page, 'Week in review')
  })
}
