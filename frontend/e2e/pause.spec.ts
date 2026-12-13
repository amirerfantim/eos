// Pause a habit: from the detail sheet, for a set time or until a date. While
// paused it's out of the ring (like a rest day), the card says so, the heatmap
// marks the days, and Resume brings it back.
import { createHabit, day, listHabits } from './api'
import { card, expect, ring, test } from './fixtures'

const short = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

type WithPause = { name: string; paused_today: boolean; paused_until: string | null }

test('pause for a week, then resume', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Walk', startedOn: day(-5) })
  await createHabit(ctx, { name: 'Swim', startedOn: day(-5) })
  await page.goto('/')
  await card(page, 'Walk').getByRole('button', { name: 'Mark done' }).click()
  await expect(ring(page)).toHaveText('50%')

  await card(page, 'Swim').getByRole('button', { name: 'Swim details' }).click()
  const pause = page.getByRole('group', { name: 'Pause' })
  await pause.getByRole('button', { name: 'Pause' }).click()
  await expect(pause.getByText('Pause for…')).toBeVisible()
  await pause.getByRole('button', { name: '1 week' }).click()

  // 1 week = today and the next 6 days.
  await expect(pause).toContainText(`until ${short(day(6))}`)
  await expect(pause).toContainText('7 days left · streak is safe')
  // The page answers before the server has saved, so wait for the save.
  const swim = async () => (await listHabits(ctx)).find((h) => h.name === 'Swim') as unknown as WithPause
  await expect.poll(async () => (await swim()).paused_until).toBe(day(6))
  expect((await swim()).paused_today).toBe(true)

  // Today's heatmap cell is marked paused, with a legend entry.
  const sheet = page.getByRole('dialog', { name: 'Swim' })
  await expect(sheet.getByRole('button', { name: /^.* — not done, paused$/ })).toHaveCount(1)
  // "Paused" in the pause box and in the heatmap legend.
  await expect(sheet.getByText('Paused', { exact: true })).toHaveCount(2)
  await page.keyboard.press('Escape')

  // Card + ring: Swim no longer counts today.
  await expect(card(page, 'Swim')).toContainText(`paused, until ${short(day(6))}`)
  await expect(ring(page)).toHaveText('100%')
  await expect(page.getByText(/1\s*of\s*1\s*lit today/)).toBeVisible()

  await page.reload()
  await card(page, 'Swim').getByRole('button', { name: 'Swim details' }).click()
  await page.getByRole('group', { name: 'Pause' }).getByRole('button', { name: 'Resume' }).click()
  await expect(page.getByRole('group', { name: 'Pause' })).toContainText('Holiday or sick?')
  await page.keyboard.press('Escape')
  await expect(card(page, 'Swim')).not.toContainText('paused')
  await expect(ring(page)).toHaveText('50%')
  const after = (await listHabits(ctx)).find((h) => h.name === 'Swim') as unknown as WithPause & { pauses: unknown[] }
  expect(after.paused_today).toBe(false)
  expect(after.pauses).toEqual([]) // started and ended today → gone
})

test('pause until a picked date; the past is untouched', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Read', startedOn: day(-5) })
  await page.goto('/')
  await card(page, 'Read').getByRole('button', { name: 'Read details' }).click()
  const pause = page.getByRole('group', { name: 'Pause' })
  await pause.getByRole('button', { name: 'Pause' }).click()
  await pause.getByLabel('Pause until').fill(day(2))
  await expect(pause).toContainText(`until ${short(day(2))}`)
  await expect(pause).toContainText('3 days left')
  await page.keyboard.press('Escape')

  const yesterday = (await listHabits(ctx, day(-1))).find((h) => h.name === 'Read') as unknown as WithPause
  expect(yesterday.paused_today).toBe(false)
  const later = (await listHabits(ctx, day(2))).find((h) => h.name === 'Read') as unknown as WithPause
  expect(later.paused_today).toBe(true)
  const after = (await listHabits(ctx, day(3))).find((h) => h.name === 'Read') as unknown as WithPause
  expect(after.paused_today).toBe(false)
})
