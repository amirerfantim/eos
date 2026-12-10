import { createHabit } from './api'
import { card, expect, expectNoHorizontalScroll, test } from './fixtures'

test('the page does not scroll behind open sheets', async ({ page, ctx }) => {
  for (let i = 1; i <= 12; i++) await createHabit(ctx, { name: `Habit ${i}`, target: i % 2 ? 1 : 3 })
  await page.goto('/')
  await expect(card(page, 'Habit 12')).toBeVisible()
  const overflow = () => page.evaluate(() => document.documentElement.style.overflow)
  const scrollY = () => page.evaluate(() => window.scrollY)

  // Open a sheet from a card far down the list (clicking scrolls to it first).
  await card(page, 'Habit 10').getByRole('button', { name: 'Habit 10 details' }).click()
  await expect(page.getByText('Activity')).toBeVisible()
  const atOpen = await scrollY()
  expect(atOpen).toBeGreaterThan(0)
  expect(await overflow()).toBe('hidden')
  // Wheel over the sheet must not move the page underneath.
  await page.mouse.move(200, 400)
  await page.mouse.wheel(0, 2000)
  await page.waitForTimeout(300)
  expect(await scrollY()).toBe(atOpen)
  await page.keyboard.press('Escape')
  await expect(page.getByText('Activity')).toHaveCount(0)
  await expect.poll(overflow).toBe('')
  expect(await scrollY()).toBe(atOpen)

  // Statistics (opened from the header) locks too.
  await page.locator('header').getByRole('button', { name: 'Statistics' }).click()
  await expect(page.getByRole('dialog', { name: 'Statistics' })).toBeVisible()
  expect(await overflow()).toBe('hidden')
  await page.keyboard.press('Escape')
  await expect.poll(overflow).toBe('')
})

test('no sideways scroll; counter names fit on a phone', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Read book', target: 20 })
  await createHabit(ctx, { name: 'Salam', target: 2 })
  await page.goto('/')
  await expectNoHorizontalScroll(page)
  for (const n of ['Read book', 'Salam']) {
    const fits = await card(page, n)
      .getByText(n, { exact: true })
      .evaluate((el) => el.scrollWidth <= el.clientWidth)
    expect(fits, `${n} is cut off`).toBe(true)
  }
})

// Regression: closing a sheet while its data was still loading left an
// invisible, never-removed overlay that kept the page locked and ate taps.
for (const which of ['stats', 'detail'] as const) {
  test(`closing the ${which} sheet while it loads really closes it`, async ({ page, ctx }) => {
    await createHabit(ctx, { name: 'Slow', target: 3 })
    await page.goto('/')
    await expect(card(page, 'Slow')).toBeVisible()
    const slow = which === 'stats' ? '**/api/v1/stats' : '**/api/v1/habits/*/completions?*'
    await page.route(slow, async (r) => {
      await new Promise((res) => setTimeout(res, 400))
      await r.continue()
    })
    if (which === 'stats') await page.locator('header').getByRole('button', { name: 'Statistics' }).click()
    else await card(page, 'Slow').getByRole('button', { name: 'Slow details' }).click()
    await page.waitForTimeout(50)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1200) // data lands mid-exit
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')
    await expect(page.locator('.fixed.inset-0.overflow-y-auto')).toHaveCount(0)
    // The page is usable: a tap reaches the card.
    await card(page, 'Slow').getByRole('button', { name: 'One more' }).click()
    await expect(card(page, 'Slow')).toContainText('1/3')
  })
}
