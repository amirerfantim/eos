// Mood: one face per day on Today, and what goes along with good days in
// Statistics.
import { createHabit, day, getMoods, setCount, setMood } from './api'
import { card, expect, expectNoHorizontalScroll, scan, test } from './fixtures'
import type { APIRequestContext, Page } from '@playwright/test'

const mood = (page: Page) => page.getByRole('region', { name: 'Mood' })
const face = (page: Page, name: string) => mood(page).getByRole('button', { name, exact: true })
const pressed = (page: Page, name: string, on: boolean) =>
  expect(face(page, name)).toHaveAttribute('aria-pressed', String(on))
const stats = async (page: Page) => {
  await page.getByRole('button', { name: 'Statistics' }).click()
  return page.getByRole('dialog', { name: 'Statistics' })
}

/** 20 days: good ones with Run, low ones with Late night; Walk on both. */
async function seed(ctx: APIRequestContext) {
  const ids = []
  for (const name of ['Run', 'Late night', 'Walk']) ids.push(await createHabit(ctx, { name, startedOn: day(-25) }))
  for (let i = 1; i <= 20; i++) {
    await setMood(ctx, day(-i), i % 2 ? 5 : 2)
    await setCount(ctx, ids[i % 2 ? 0 : 1], day(-i), 1)
    if (i % 4 < 2) await setCount(ctx, ids[2], day(-i), 1)
  }
}

test('tap a face, change it, clear it', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Read' })
  await page.goto('/')
  await face(page, 'Good').click()
  await pressed(page, 'Good', true)
  await face(page, 'Great').click()
  await pressed(page, 'Great', true)
  await pressed(page, 'Good', false)
  await expect.poll(() => getMoods(ctx)).toEqual([{ date: day(0), mood: 5 }])
  await page.reload()
  await pressed(page, 'Great', true)
  await face(page, 'Great').click()
  await pressed(page, 'Great', false)
  await expect.poll(() => getMoods(ctx)).toEqual([])
})

test('a past day has its own mood', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Read', startedOn: day(-5) })
  await setMood(ctx, day(0), 4)
  await page.goto('/')
  await pressed(page, 'Good', true)
  await page.getByRole('tablist', { name: 'Pick a day' }).getByRole('tab').nth(-2).click()
  await expect(mood(page)).toContainText('How was it?')
  await pressed(page, 'Good', false)
  await face(page, 'Bad').click()
  await expect.poll(() => getMoods(ctx)).toEqual([
    { date: day(-1), mood: 2 },
    { date: day(0), mood: 4 },
  ])
})

test('works offline, survives a reload, and is sent later', async ({ page, ctx, context }) => {
  await createHabit(ctx, { name: 'Read' })
  await page.goto('/')
  // The service worker must control the page, or an offline reload can't open it.
  const ready = () => page.evaluate(async () => void (await navigator.serviceWorker.ready))
  await ready()
  await page.reload()
  await ready()
  await expect(card(page, 'Read')).toBeVisible()
  await context.setOffline(true)
  await face(page, 'Okay').click()
  await pressed(page, 'Okay', true)
  await page.waitForTimeout(1500) // saved to storage
  await page.reload()
  await pressed(page, 'Okay', true)
  expect(await getMoods(ctx)).toEqual([])
  await context.setOffline(false)
  await expect.poll(() => getMoods(ctx), { timeout: 15_000 }).toEqual([{ date: day(0), mood: 3 }])
  await pressed(page, 'Okay', true)
})

test('statistics: the last days, then which habits go along with them', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Read', startedOn: day(-5) })
  await page.goto('/')
  let s = await stats(page)
  await expect(s).toContainText('Tap a face on Today once a day')
  await expect(s).toContainText('14 more days with a mood')
  await page.keyboard.press('Escape')

  await seed(ctx)
  await page.reload()
  s = await stats(page)
  await expect(s.getByRole('img', { name: /^Mood over the last 30 days: 3\.5 of 5 on average, from 20 days/ })).toBeVisible()
  await expect(s.getByRole('list', { name: 'Better days with' }).getByRole('listitem')).toHaveCount(1)
  await expect(s.getByRole('list', { name: 'Better days with' })).toContainText('Run5.0 when done, / 2.0')
  await expect(s.getByRole('list', { name: 'Lower days with' })).toContainText('Late night2.0 when done, / 5.0')
  await expect(s).toContainText('No clear difference: Walk.')
  await expect(s).toContainText('not what causes what')
})

for (const theme of ['dark', 'light'] as const) {
  test(`fits a small phone, no accessibility problems (${theme})`, async ({ page, ctx }) => {
    await page.setViewportSize({ width: 360, height: 780 })
    await seed(ctx)
    await setMood(ctx, day(0), 4)
    await page.addInitScript((t) => localStorage.setItem('eos-theme', t), theme)
    await page.goto('/')
    await pressed(page, 'Good', true)
    await expectNoHorizontalScroll(page)
    await scan(page, 'Today with a mood')
    const s = await stats(page)
    await s.getByRole('list', { name: 'Better days with' }).scrollIntoViewIfNeeded()
    await scan(page, 'Statistics with mood')
  })
}
