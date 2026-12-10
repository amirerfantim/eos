// Shared fixtures: every test starts from an empty (throwaway) database and
// gets `ctx` for quick API setup.
import { test as base, expect, type Locator, type Page } from '@playwright/test'
import { api, resetAll } from './api'
import type { APIRequestContext } from '@playwright/test'

export const test = base.extend<{ ctx: APIRequestContext }>({
  // Playwright requires the `{}` (fixture dependencies) to be a destructuring.
  // oxlint-disable-next-line no-empty-pattern
  ctx: async ({}, provide) => {
    const ctx = await api()
    await resetAll(ctx)
    await provide(ctx)
    await ctx.dispose()
  },
})
export { expect }

/** A habit's card on the Today list. */
export function card(page: Page, name: string): Locator {
  return page.locator('main [aria-pressed]').filter({ has: page.getByText(name, { exact: true }) })
}

/** The swipe drawer that belongs to a card (sibling of the card surface). */
export function drawer(page: Page, name: string): Locator {
  return card(page, name).locator('xpath=..')
}

/** Swipe a card left to reveal its Detail / Edit / Archive drawer. */
export async function openDrawer(page: Page, name: string) {
  const c = card(page, name)
  await c.scrollIntoViewIfNeeded()
  const box = (await c.boundingBox())!
  const y = box.y + box.height / 2
  const x = box.x + box.width * 0.6
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 12; i++) await page.mouse.move(x - i * 18, y)
  await page.mouse.up()
  await expect(drawer(page, name).getByRole('button', { name: /Archive|Restore/ })).toBeInViewport()
}

/** Today's ring percentage text, e.g. "50%". */
export function ring(page: Page): Locator {
  return page.locator('header').getByText(/^\d+%$/)
}

/** Wait until there's no horizontal overflow (page wider than the viewport). */
export async function expectNoHorizontalScroll(page: Page) {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
  expect(sw).toBeLessThanOrEqual(iw)
}
