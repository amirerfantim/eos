// "Skip today": one tap in the card's swipe menu takes a single day off (a
// one-day pause) — out of the ring, streak kept — and one tap undoes it.
import { createHabit, day, listHabits } from './api'
import { card, drawer, expect, openDrawer, ring, scan, test } from './fixtures'

type H = { name: string; paused_today: boolean; current_streak: number; pauses: { start: string; end: string }[] }
const find = async (ctx: Parameters<typeof listHabits>[0], name: string, on?: string) =>
  (await listHabits(ctx, on)).find((h) => h.name === name) as unknown as H

test('skip today from the card, then undo', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Swim', startedOn: day(-5) })
  for (const d of [-3, -2, -1]) await ctx.put(`habits/${id}/completions/${day(d)}`, { data: { count: 1 } })
  await createHabit(ctx, { name: 'Walk', startedOn: day(-5) })
  await page.goto('/')
  await card(page, 'Walk').getByRole('button', { name: 'Mark done' }).click()
  await expect(ring(page)).toHaveText('50%')

  await openDrawer(page, 'Swim')
  await drawer(page, 'Swim').getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(card(page, 'Swim')).toContainText('skipped')
  await expect(ring(page)).toHaveText('100%')
  await expect.poll(async () => (await find(ctx, 'Swim')).pauses).toEqual([{ start: day(0), end: day(0) }])
  expect((await find(ctx, 'Swim')).current_streak).toBe(3) // safe
  expect((await find(ctx, 'Swim', day(1))).paused_today).toBe(false) // back tomorrow
  await scan(page, 'Today with a skipped habit')

  // The detail says the same.
  await page.reload()
  await card(page, 'Swim').getByRole('button', { name: 'Swim details' }).click()
  const pause = page.getByRole('group', { name: 'Pause' })
  await expect(pause).toContainText('just today')
  await expect(pause).toContainText('Back tomorrow · streak is safe')
  await page.keyboard.press('Escape')

  await openDrawer(page, 'Swim')
  await drawer(page, 'Swim').getByRole('button', { name: 'Unskip' }).click()
  await expect(card(page, 'Swim')).not.toContainText('skipped')
  await expect(ring(page)).toHaveText('50%')
  await expect.poll(async () => (await find(ctx, 'Swim')).pauses).toEqual([])
})

test('offered only where it makes sense', async ({ page, ctx }) => {
  const skip = (name: string) => drawer(page, name).getByRole('button', { name: 'Skip', exact: true })
  const done = await createHabit(ctx, { name: 'Done', startedOn: day(-5) })
  await ctx.put(`habits/${done}/completions/${day(0)}`, { data: { count: 1 } })
  await createHabit(ctx, { name: 'Weekly', period: 'week', target: 3, startedOn: day(-5) })
  const away = await createHabit(ctx, { name: 'Away', startedOn: day(-5) })
  await ctx.post(`habits/${away}/pause`, { data: { until: day(6) } }) // skipping would cut this short
  await createHabit(ctx, { name: 'Open', startedOn: day(-5) })
  await page.goto('/')
  await expect(skip('Open')).toHaveCount(1)
  for (const name of ['Done', 'Weekly', 'Away']) await expect(skip(name)).toHaveCount(0)

  // Not on a past day.
  await page.getByRole('tablist', { name: 'Pick a day' }).getByRole('tab').nth(-2).click()
  await expect(page.getByRole('button', { name: 'Today', exact: true })).toBeVisible()
  await expect(card(page, 'Open')).toBeVisible()
  await expect(skip('Open')).toHaveCount(0)
})

test('keyboard: skip from the detail', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Read', startedOn: day(-5) })
  await page.goto('/')
  await card(page, 'Read').getByRole('button', { name: 'Read details' }).press('Enter')
  const pause = page.getByRole('group', { name: 'Pause' })
  await pause.getByRole('button', { name: 'Pause' }).press('Enter')
  await pause.getByRole('button', { name: 'Just today' }).press('Enter')
  await expect(pause).toContainText('just today')
  await pause.getByRole('button', { name: 'Unskip' }).press('Enter')
  await expect(pause).toContainText('Holiday or sick?')
})
