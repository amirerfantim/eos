// Shared fixtures: every test starts from an empty (throwaway) database and
// gets `ctx` for quick API setup.
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect, type Locator, type Page } from '@playwright/test'
import { api, CLIENT_HEADERS, EMAIL, PASSWORD, resetAll } from './api'
import type { APIRequestContext } from '@playwright/test'

export const test = base.extend<{ ctx: APIRequestContext; signedIn: boolean }>({
  // Each test's browser starts signed in (its own session), unless it sets
  // `test.use({ signedIn: false })`.
  signedIn: [true, { option: true }],
  page: async ({ page, signedIn }, provide) => {
    if (signedIn) {
      const r = await page.request.post('/api/v1/auth/login', {
        data: { email: EMAIL, password: PASSWORD },
        headers: CLIENT_HEADERS,
      })
      if (!r.ok()) throw new Error(`login failed: ${r.status()} ${await r.text()}`)
    }
    await provide(page)
  },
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

/** A habit's card (its list item) on the Today list. */
export function card(page: Page, name: string): Locator {
  return page.locator(`main li[data-habit="${name}"]`)
}

/** The swipe drawer's buttons live inside the card's list item. */
export function drawer(page: Page, name: string): Locator {
  return card(page, name)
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

/** Axe scan; fails on serious/critical WCAG A/AA violations. */
export async function scan(page: Page, where: string) {
  // Let entrance animations finish (axe would measure contrast mid-fade).
  await page.waitForTimeout(900)
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  const report = bad.map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 4).map((n) => n.target.join(' ')).join('\n  ')}`)
  expect(report, `${where}:\n${report.join('\n')}`).toEqual([])
}
