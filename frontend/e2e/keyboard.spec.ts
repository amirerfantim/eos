// Keyboard-only use: dialogs trap and return focus, habits reorder with the
// arrow keys, and the habit form (incl. the number wheel) works without a mouse.
import { createHabit, listHabits } from './api'
import { card, expect, test } from './fixtures'
import type { Page } from '@playwright/test'

const activeInside = (page: Page, sel: string) =>
  page.evaluate((s) => !!document.activeElement?.closest(s), sel)

test('a sheet takes focus, keeps Tab inside, and gives focus back', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Run', target: 3 })
  await page.goto('/')
  const opener = card(page, 'Run').getByRole('button', { name: 'Run details' })
  await opener.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Run' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toBeFocused()
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    expect(await activeInside(page, '[role="dialog"][aria-label="Run"]'), `Tab #${i + 1} left the sheet`).toBe(true)
  }
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Shift+Tab')
    expect(await activeInside(page, '[role="dialog"][aria-label="Run"]')).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('reorder habits with the arrow keys on the grip', async ({ page, ctx }) => {
  for (const n of ['A', 'B', 'C']) await createHabit(ctx, { name: n })
  await page.goto('/')
  const grip = card(page, 'B').getByRole('button', { name: 'Reorder B' })
  await grip.focus()
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await listHabits(ctx)).map((h) => h.name)).toEqual(['B', 'A', 'C'])
  await expect(page.getByRole('status').filter({ hasText: 'Moved' })).toHaveText('Moved B to position 1 of 3')
  await expect(card(page, 'B').getByRole('button', { name: 'Reorder B' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect.poll(async () => (await listHabits(ctx)).map((h) => h.name)).toEqual(['A', 'C', 'B'])
  await page.keyboard.press('ArrowDown') // already last: nothing happens
  await expect.poll(async () => (await listHabits(ctx)).map((h) => h.name)).toEqual(['A', 'C', 'B'])
  const order = await page.locator('main li[data-habit]').evaluateAll((els) => els.map((e) => e.getAttribute('data-habit')))
  expect(order).toEqual(['A', 'C', 'B'])
})

test('create a counted habit with the keyboard only', async ({ page, ctx }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New habit/ }).first().focus()
  await page.keyboard.press('Enter')
  const form = page.getByRole('dialog', { name: 'New habit' })
  await expect(form).toBeFocused()
  await form.getByPlaceholder('Habit name').focus()
  await page.keyboard.type('Pushups')
  const wheel = form.getByRole('listbox', { name: 'times per period' })
  await wheel.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(wheel.getByRole('option', { selected: true })).toHaveText('3')
  await page.keyboard.press('End')
  await expect(wheel.getByRole('option', { selected: true })).toHaveText('99')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await form.getByRole('button', { name: 'Create habit' }).focus()
  await page.keyboard.press('Enter')
  await expect(card(page, 'Pushups')).toContainText('0/4')
  await expect.poll(async () => (await listHabits(ctx))[0] as unknown as { target: number }).toMatchObject({ target: 4 })
})
