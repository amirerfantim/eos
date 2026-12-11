// Automated accessibility scan (axe-core) of every screen, in both themes.
// Fails on serious/critical WCAG A/AA violations.
import AxeBuilder from '@axe-core/playwright'
import { createHabit, day, setCount, setNote } from './api'
import { card, expect, test } from './fixtures'
import type { Page } from '@playwright/test'

async function scan(page: Page, where: string) {
  // Let entrance animations finish (axe would measure contrast mid-fade).
  await page.waitForTimeout(900)
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  const report = bad.map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 4).map((n) => n.target.join(' ')).join('\n  ')}`)
  expect(report, `${where}:\n${report.join('\n')}`).toEqual([])
}

for (const theme of ['dark', 'light'] as const) {
  test(`no serious accessibility problems (${theme})`, async ({ page, ctx }) => {
    const run = await createHabit(ctx, { name: 'Run', target: 5, unit: 'km', startedOn: day(-30) })
    await createHabit(ctx, { name: 'Floss', startedOn: day(-30) })
    const old = await createHabit(ctx, { name: 'Old', startedOn: day(-30) })
    for (let i = 1; i < 20; i += 2) await setCount(ctx, run, day(-i), 3)
    await setNote(ctx, run, day(-1), 'felt easy')
    await ctx.post(`habits/${old}/archive`)
    await page.addInitScript((t) => localStorage.setItem('eos-theme', t), theme)
    await page.goto('/')
    await expect(card(page, 'Run')).toBeVisible()
    await scan(page, 'Today')

    await card(page, 'Run').getByRole('button', { name: 'Run details' }).click()
    await expect(page.getByText('Activity')).toBeVisible()
    await scan(page, 'Habit detail')
    await page.keyboard.press('Escape')

    await page.locator('header').getByRole('button', { name: 'Statistics' }).click()
    await expect(page.getByRole('dialog', { name: 'Statistics' }).getByRole('heading', { name: 'Year at a glance' })).toBeVisible()
    await scan(page, 'Statistics')
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: /^Archived/ }).click()
    await expect(page.getByRole('dialog', { name: 'Archived habits' })).toBeVisible()
    await scan(page, 'Archive')
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: /^Backup/ }).click()
    await expect(page.getByRole('dialog', { name: 'Backup and restore' })).toBeVisible()
    await scan(page, 'Backup')
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: /New habit/ }).first().click()
    await expect(page.getByPlaceholder('Habit name')).toBeVisible()
    await scan(page, 'Habit form')
  })
}
