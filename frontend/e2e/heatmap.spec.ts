import { createHabit, day, getCounts, setCount } from './api'
import { card, expect, test } from './fixtures'
import type { Page } from '@playwright/test'

async function openDetail(page: Page, name: string) {
  await card(page, name).getByRole('button', { name: `${name} details` }).click()
  const sheet = page.locator('.max-w-md').filter({ hasText: 'Activity' })
  await expect(sheet).toBeVisible()
  return sheet
}

const cellLabel = (offset: number) =>
  new Date(`${day(offset)}T12:00:00`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })

test('counted habit: a partial day is not "done", and the day editor sets exact counts', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Pages', target: 5, startedOn: day(-10) })
  await setCount(ctx, id, day(-2), 2)
  await setCount(ctx, id, day(-3), 5)
  await page.goto('/')
  const sheet = await openDetail(page, 'Pages')

  // Stats count met days only: 1 (not 2).
  await expect(sheet.getByText('Days met').locator('xpath=../..')).toContainText('1')
  const partial = sheet.getByRole('button', { name: new RegExp(`^${cellLabel(-2)} — 2 of 5$`) })
  await expect(partial).toBeVisible()

  // Tap → editor; + twice; fill; then clear.
  await partial.click()
  const short = new Date(`${day(-2)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  await sheet.getByRole('button', { name: `One more on ${short}` }).click()
  await sheet.getByRole('button', { name: `One more on ${short}` }).click()
  await expect.poll(async () => (await getCounts(ctx, id)).find((d) => d.date === day(-2))?.count).toBe(4)
  await sheet.getByRole('button', { name: `Fill ${short} to goal` }).click()
  await expect.poll(async () => (await getCounts(ctx, id)).find((d) => d.date === day(-2))?.count).toBe(5)
  await expect(sheet.getByText('Days met').locator('xpath=../..')).toContainText('2')
  await sheet.getByRole('button', { name: `Clear ${short}` }).click()
  await expect.poll(async () => (await getCounts(ctx, id)).some((d) => d.date === day(-2))).toBe(false)
})

test('binary habit: a tap on a past day toggles it', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Floss', startedOn: day(-10) })
  await page.goto('/')
  const sheet = await openDetail(page, 'Floss')
  const cell = sheet.getByRole('button', { name: new RegExp(`^${cellLabel(-4)} — `) })
  await expect(cell).toHaveAttribute('aria-label', /not done$/)
  await cell.click()
  await expect(cell).toHaveAttribute('aria-label', /— done$/)
  await expect.poll(async () => (await getCounts(ctx, id)).map((d) => d.date)).toEqual([day(-4)])
  // No editor for a yes/no habit.
  await expect(sheet.getByRole('button', { name: /^One more on/ })).toHaveCount(0)
  await cell.click()
  await expect.poll(async () => (await getCounts(ctx, id)).length).toBe(0)
})

test('heatmap pages to older weeks and back', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Run', startedOn: day(-200) })
  await page.goto('/')
  const sheet = await openDetail(page, 'Run')
  const range = sheet.getByRole('button', { name: 'Older' }).locator('xpath=../..').locator('span').first()
  const first = await range.textContent()
  await expect(sheet.getByRole('button', { name: 'Newer' })).toBeDisabled()
  await sheet.getByRole('button', { name: 'Older' }).click()
  await expect(range).not.toHaveText(first!)
  await sheet.getByRole('button', { name: 'Newer' }).click()
  await expect(range).toHaveText(first!)
})
