import { createHabit, day, getCounts, listArchived, listHabits, setCount } from './api'
import { card, drawer, expect, openDrawer, test } from './fixtures'

const names = async (ctx: Parameters<typeof listHabits>[0]) => (await listHabits(ctx)).map((h) => h.name)

test('archive from the drawer, then Undo puts it back in its old place', async ({ page, ctx }) => {
  for (const n of ['A', 'B', 'C']) await createHabit(ctx, { name: n })
  await page.goto('/')
  await openDrawer(page, 'B')
  await drawer(page, 'B').getByRole('button', { name: 'Archive' }).click()
  await expect(card(page, 'B')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Archived' })).toContainText('Archived B')
  await expect.poll(() => names(ctx)).toEqual(['A', 'C'])

  await page.getByRole('status').filter({ hasText: 'Archived' }).getByRole('button', { name: 'Undo' }).click()
  await expect(card(page, 'B')).toBeVisible()
  await expect.poll(() => names(ctx)).toEqual(['A', 'B', 'C'])
  await expect(page.locator('main li[data-habit]')).toHaveText([/A/, /B/, /C/])
})

test('archived habit keeps its history, is read-only, and can be restored or deleted', async ({ page, ctx }) => {
  const keep = await createHabit(ctx, { name: 'Keep', startedOn: day(-5) })
  const gone = await createHabit(ctx, { name: 'Gone', startedOn: day(-5) })
  await setCount(ctx, gone, day(-1), 1)
  await page.goto('/')
  await openDrawer(page, 'Gone')
  await drawer(page, 'Gone').getByRole('button', { name: 'Archive' }).click()
  await expect.poll(async () => (await listArchived(ctx)).map((h) => h.name)).toEqual(['Gone'])

  // Yesterday still shows it, done, and locked.
  const yest = new Date(`${day(-1)}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  await page.getByRole('tab', { name: new RegExp(yest) }).click()
  const past = card(page, 'Gone')
  await expect(past).toContainText('archived')
  await expect(past.getByRole('button', { name: 'Mark not done' })).toBeDisabled()

  // Archive sheet → history is read-only.
  await page.getByRole('tab', { name: /today/ }).click()
  await page.getByRole('button', { name: /^Archived/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Archived habits' })
  await sheet.getByRole('button', { name: /^\S*\s*Gone.*open history$/ }).click()
  const detail = page.locator('.max-w-md').filter({ hasText: 'Activity' })
  await expect(detail.getByText(/history kept, read-only/)).toBeVisible()
  await expect(detail.locator('button[aria-pressed][aria-label*="—"]').first()).toBeDisabled()
  await detail.getByRole('button', { name: 'Back' }).click()

  // Delete forever needs two taps.
  await sheet.getByRole('button', { name: 'Delete Gone' }).click()
  await expect(sheet.getByRole('button', { name: 'Confirm: delete Gone forever' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Confirm: delete Gone forever' }).click()
  await expect(sheet.getByText('Nothing archived.')).toBeVisible()
  // The sheet updates optimistically; wait for the server to catch up.
  await expect.poll(async () => (await listArchived(ctx)).length).toBe(0)
  void keep
})

test('restore from the archive sheet', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Nap' })
  await setCount(ctx, id, day(), 1)
  await ctx.post(`habits/${id}/archive`)
  await page.goto('/')
  await page.getByRole('button', { name: /^Archived/ }).click()
  await page.getByRole('dialog', { name: 'Archived habits' }).getByRole('button', { name: 'Restore Nap' }).click()
  await page.getByRole('dialog', { name: 'Archived habits' }).getByRole('button', { name: 'Back' }).click()
  await expect(card(page, 'Nap')).toBeVisible()
  expect((await getCounts(ctx, id)).length).toBe(1) // history intact
})
