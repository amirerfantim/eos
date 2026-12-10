import { createHabit, day, listHabits } from './api'
import { card, expect, expectNoHorizontalScroll, ring, test } from './fixtures'

test('create a habit from the form and complete it', async ({ page, ctx }) => {
  await page.goto('/')
  await expect(page.getByText('No habits yet')).toBeVisible()
  await page.getByRole('button', { name: /New habit/ }).click()
  await page.getByPlaceholder('Habit name').fill('Stretch')
  await page.getByRole('button', { name: 'Create habit' }).click()

  const c = card(page, 'Stretch')
  await expect(c).toBeVisible()
  await expect(ring(page)).toHaveText('0%')
  await c.getByRole('button', { name: 'Mark done' }).click()
  await expect(ring(page)).toHaveText('100%')
  await expect(page.getByText(/1\s*of\s*1\s*lit today/)).toBeVisible()
  await expect.poll(async () => (await listHabits(ctx))[0]?.done_today).toBe(true)

  // Survives a reload (it really saved).
  await page.reload()
  await expect(card(page, 'Stretch').getByRole('button', { name: 'Mark not done' })).toBeVisible()
  await expectNoHorizontalScroll(page)
})

test('counted goal: + and − move the count, the water and the ring', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Read', target: 4 })
  await createHabit(ctx, { name: 'Walk' })
  await page.goto('/')
  const c = card(page, 'Read')
  await expect(c).toContainText('0/4')

  await c.getByRole('button', { name: 'One more' }).click()
  await c.getByRole('button', { name: 'One more' }).click()
  await expect(c).toContainText('2/4')
  // 2 of 4 on one of two habits → (0.5 + 0) / 2 = 25%.
  await expect(ring(page)).toHaveText('25%')
  await expect(c.locator('canvas')).toHaveCount(1)
  await expect.poll(async () => (await listHabits(ctx)).find((h) => h.name === 'Read')?.count_today).toBe(2)

  await c.getByRole('button', { name: 'One less' }).click()
  await expect(c).toContainText('1/4')
  await expect.poll(async () => (await listHabits(ctx)).find((h) => h.name === 'Read')?.count_today).toBe(1)
})

test('travel to a past day and backfill it', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Journal', startedOn: day(-3) })
  await page.goto('/')
  const yesterday = new Date(`${day(-1)}T12:00:00`)
  const label = yesterday.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  await page.getByRole('tab', { name: new RegExp(`^${label},`) }).click()
  await expect(page.getByRole('button', { name: /Today/ })).toBeVisible()
  await card(page, 'Journal').getByRole('button', { name: 'Mark done' }).click()
  await expect.poll(async () => (await listHabits(ctx, day(-1))).find((h) => h.id === id)?.done_today).toBe(true)
  // Today is untouched.
  expect((await listHabits(ctx)).find((h) => h.id === id)?.done_today).toBe(false)
})

test('theme toggle persists across reloads', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: /light theme/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})
