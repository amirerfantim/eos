import { createHabit, day, getNotes, setNote } from './api'
import { card, expect, test } from './fixtures'
import type { Page } from '@playwright/test'

async function openDetail(page: Page, name: string) {
  await card(page, name).getByRole('button', { name: `${name} details` }).click()
  const sheet = page.locator('.max-w-md').filter({ hasText: 'Activity' })
  await expect(sheet).toBeVisible()
  return sheet
}

const cellName = (offset: number) =>
  new Date(`${day(offset)}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

test('add, edit and delete a note; it marks the heatmap', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Run', startedOn: day(-5) })
  await page.goto('/')
  const sheet = await openDetail(page, 'Run')
  const notes = sheet.getByRole('region', { name: 'Notes' })
  await expect(notes).toContainText('No notes yet')

  await notes.getByRole('button', { name: 'Add note' }).click()
  await notes.getByRole('textbox', { name: 'Note text' }).fill('5 km, felt easy')
  await expect(notes).toContainText('15/500')
  await notes.getByRole('button', { name: 'Save' }).click()
  await expect(notes.getByRole('button', { name: /5 km, felt easy/ })).toBeVisible()
  await expect.poll(() => getNotes(ctx, id)).toEqual([{ date: day(0), text: '5 km, felt easy' }])
  await expect(sheet.getByRole('button', { name: new RegExp(`^${cellName(0)} — .*has a note$`) })).toBeVisible()

  // Edit
  await notes.getByRole('listitem').getByRole('button').first().click()
  await notes.getByRole('textbox', { name: 'Note text' }).fill('6 km')
  await notes.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => (await getNotes(ctx, id))[0]?.text).toBe('6 km')

  // Delete
  await notes.getByRole('listitem').getByRole('button').first().click()
  await notes.getByRole('button', { name: 'Delete note' }).click()
  await expect(notes).toContainText('No notes yet')
  await expect.poll(async () => (await getNotes(ctx, id)).length).toBe(0)
})

test('a note for another day, and Escape closes only the composer', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Read', startedOn: day(-5) })
  await page.goto('/')
  const sheet = await openDetail(page, 'Read')
  const notes = sheet.getByRole('region', { name: 'Notes' })
  await notes.getByRole('button', { name: 'Add note' }).click()
  await notes.getByLabel('Note day').fill(day(-2))
  await notes.getByRole('textbox', { name: 'Note text' }).fill('chapter 3')
  await notes.getByRole('textbox', { name: 'Note text' }).press('Escape')
  await expect(notes.getByRole('textbox', { name: 'Note text' })).toHaveCount(0)
  await expect(sheet).toBeVisible() // the sheet stayed open
  expect(await getNotes(ctx, id)).toEqual([]) // cancelled, nothing saved

  await notes.getByRole('button', { name: 'Add note' }).click()
  await notes.getByLabel('Note day').fill(day(-2))
  await notes.getByRole('textbox', { name: 'Note text' }).fill('chapter 3')
  await notes.getByRole('textbox', { name: 'Note text' }).press('Control+Enter')
  await expect.poll(() => getNotes(ctx, id)).toEqual([{ date: day(-2), text: 'chapter 3' }])
})

test("the heatmap day editor's Note button opens that day's note", async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Pages', target: 5, startedOn: day(-6) })
  await setNote(ctx, id, day(-3), 'slow day')
  await page.goto('/')
  const sheet = await openDetail(page, 'Pages')
  await sheet.getByRole('button', { name: new RegExp(`^${cellName(-3)} — `) }).click()
  const short = new Date(`${day(-3)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  await sheet.getByRole('button', { name: `Note for ${short}` }).click()
  await expect(sheet.getByRole('textbox', { name: 'Note text' })).toHaveValue('slow day')
})

test('notes on an archived habit are read-only', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Old', startedOn: day(-5) })
  await setNote(ctx, id, day(-1), 'kept')
  await ctx.post(`habits/${id}/archive`)
  await page.goto('/')
  await page.getByRole('button', { name: /^Archived/ }).click()
  await page.getByRole('dialog', { name: 'Archived habits' }).getByRole('button', { name: /^\S*\s*Old.*open history$/ }).click()
  const notes = page.getByRole('region', { name: 'Notes' })
  await expect(notes.getByRole('button', { name: /kept/ })).toBeDisabled()
  await expect(notes.getByRole('button', { name: 'Add note' })).toHaveCount(0)
})
