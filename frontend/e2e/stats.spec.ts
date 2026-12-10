import { createHabit, day, setCount } from './api'
import { expect, expectNoHorizontalScroll, test } from './fixtures'

test('statistics: rates, filter, weekly note, records, year', async ({ page, ctx }) => {
  const run = await createHabit(ctx, { name: 'Run', startedOn: day(-14) })
  const gym = await createHabit(ctx, { name: 'Gym', target: 3, period: 'week', startedOn: day(-14) })
  for (let i = 1; i <= 14; i += 2) await setCount(ctx, run, day(-i), 1)
  await setCount(ctx, gym, day(-2), 1)

  await page.goto('/')
  await page.locator('header').getByRole('button', { name: 'Statistics' }).click()
  const s = page.getByRole('dialog', { name: 'Statistics' })
  await expect(s.getByRole('heading', { name: 'Completion rate by week' })).toBeVisible()
  await expect(s.getByRole('heading', { name: 'Year at a glance' })).toBeVisible()
  await expect(s.getByRole('heading', { name: 'Totals & records' })).toBeVisible()
  await expectNoHorizontalScroll(page)

  // Months view.
  await s.getByRole('button', { name: 'Months' }).click()
  await expect(s.getByRole('heading', { name: 'Completion rate by month' })).toBeVisible()

  // A weekly habit: no weekday chart, records tiles instead of the list.
  await s.getByRole('tab', { name: /Gym/ }).click()
  await expect(s.getByText(/Weekly goals aren’t judged day by day/)).toBeVisible()
  await expect(s.getByText('Best month', { exact: true })).toBeVisible()
  await expect(s.getByRole('heading', { name: 'Year at a glance' })).toHaveCount(0)

  // Run: 7 of 14 completed days → 50% all time.
  await s.getByRole('tab', { name: /Run/ }).click()
  await expect(s.getByText('All time', { exact: true }).locator('xpath=..')).toContainText('50%')
})
