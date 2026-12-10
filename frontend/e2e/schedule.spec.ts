import { createHabit, day, listHabits } from './api'
import { card, drawer, expect, openDrawer, ring, test } from './fixtures'

const LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const todayIdx = (new Date(`${day(0)}T12:00:00`).getDay() + 6) % 7 // Mon = 0

test('a habit with today off shows a rest day and stays out of the ring', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Walk' })
  await page.goto('/')
  await page.getByRole('button', { name: /New habit/ }).click()
  await page.getByPlaceholder('Habit name').fill('Gym')
  const days = page.getByRole('group', { name: 'Scheduled days' })
  await expect(days.getByRole('button', { pressed: true })).toHaveCount(7)
  await days.getByRole('button', { name: LONG[todayIdx] }).click()
  await expect(days.getByRole('button', { name: LONG[todayIdx] })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Create habit' }).click()

  const gym = card(page, 'Gym')
  await expect(gym).toContainText('rest day')
  const saved = (await listHabits(ctx)).find((h) => h.name === 'Gym') as unknown as { days: number[]; scheduled_today: boolean }
  expect(saved.days).toHaveLength(6)
  expect(saved.days).not.toContain(todayIdx)
  expect(saved.scheduled_today).toBe(false)

  // Only Walk counts today.
  await card(page, 'Walk').getByRole('button', { name: 'Mark done' }).click()
  await expect(ring(page)).toHaveText('100%')
  await expect(page.getByText(/1\s*of\s*1\s*lit today/)).toBeVisible()

  // Detail: schedule under the name; today's cell is a rest day.
  await gym.getByRole('button', { name: 'Gym details' }).click()
  const sheet = page.locator('.max-w-md').filter({ hasText: 'Activity' })
  await expect(sheet.getByText(/1 × per day · /)).toBeVisible()
  const todayLabel = new Date(`${day(0)}T12:00:00`).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })
  await expect(sheet.getByRole('button', { name: new RegExp(`^${todayLabel} — .*rest day$`) })).toBeVisible()
  await expect(sheet.getByText('Rest', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
})

test('editing the schedule back to every day ends the rest day', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Gym', days: [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== todayIdx) })
  await page.goto('/')
  await expect(card(page, 'Gym')).toContainText('rest day')
  await openDrawer(page, 'Gym')
  await drawer(page, 'Gym').getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('button', { name: 'Every day' }).click()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(card(page, 'Gym')).not.toContainText('rest day')
  await expect.poll(async () => ((await listHabits(ctx))[0] as unknown as { days: number[] }).days).toHaveLength(7)
})

test('the last scheduled day cannot be switched off', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New habit/ }).click()
  const days = page.getByRole('group', { name: 'Scheduled days' })
  for (let d = 0; d < 7; d++) await days.getByRole('button', { name: LONG[d] }).click()
  // Six turned off; the seventh (Sunday) refused.
  await expect(days.getByRole('button', { pressed: true })).toHaveCount(1)
  await expect(days.getByRole('button', { name: 'Sunday' })).toHaveAttribute('aria-pressed', 'true')
  // Weekly goals have no schedule.
  await page.getByRole('button', { name: 'per week' }).click()
  await expect(days).toHaveCount(0)
})
