import fs from 'node:fs'
import { createHabit, day, getCounts, getNotes, listArchived, listHabits, resetAll, setCount, setNote } from './api'
import { card, expect, test } from './fixtures'
import type { Page } from '@playwright/test'

async function openBackup(page: Page) {
  await page.getByRole('button', { name: /^Backup/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Backup and restore' })
  await expect(sheet).toBeVisible()
  return sheet
}

test('download a backup, wipe everything, import it back', async ({ page, ctx }, info) => {
  const run = await createHabit(ctx, { name: 'Run', target: 5, unit: 'km', days: [0, 2, 4], startedOn: day(-20) })
  const old = await createHabit(ctx, { name: 'Old', startedOn: day(-20) })
  await setCount(ctx, run, day(-3), 4)
  await setNote(ctx, run, day(-3), 'hills, tough')
  await setCount(ctx, old, day(-10), 1)
  await ctx.post(`habits/${old}/archive`)

  await page.goto('/')
  let sheet = await openBackup(page)
  const [dl] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: /Download backup/ }).click()])
  expect(dl.suggestedFilename()).toMatch(/^eos-backup-\d{4}-\d{2}-\d{2}\.json$/)
  const file = info.outputPath('backup.json')
  await dl.saveAs(file)
  const json = JSON.parse(fs.readFileSync(file, 'utf8'))
  expect(json.format).toBe('eos-backup')
  expect(json.habits.map((h: { name: string }) => h.name)).toEqual(['Run', 'Old'])

  const [csv] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: /spreadsheets/ }).click()])
  const csvPath = info.outputPath('eos.csv')
  await csv.saveAs(csvPath)
  const raw = fs.readFileSync(csvPath, 'utf8')
  expect(raw.startsWith('\ufeff')).toBe(true) // BOM → Excel reads UTF-8
  const csvText = raw.slice(1)
  expect(csvText.split(/\r?\n/)[0]).toBe('habit,date,count,target,period,unit,note,archived')
  expect(csvText).toContain(`Run,${day(-3)},4,5,day,km,"hills, tough",`)

  // Wipe, reload: empty app — import from the footer link.
  await resetAll(ctx)
  await page.reload()
  await expect(page.getByText('No habits yet')).toBeVisible()
  sheet = await openBackup(page)
  await sheet.getByLabel('Backup file').setInputFiles(file)
  await expect(sheet.getByRole('status')).toContainText('2 habits · 2 days of progress · 1 note')
  await sheet.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(sheet.getByRole('status').filter({ hasText: 'Imported' })).toContainText('Imported 2 habits (2 days, 1 note)')
  await sheet.getByRole('button', { name: 'Back', exact: true }).click()

  await expect(card(page, 'Run')).toBeVisible()
  const restored = (await listHabits(ctx))[0] as unknown as { id: string; days: number[]; unit: string }
  expect(restored.days).toEqual([0, 2, 4])
  expect(restored.unit).toBe('km')
  expect(await getCounts(ctx, restored.id)).toEqual([{ date: day(-3), count: 4 }])
  expect(await getNotes(ctx, restored.id)).toEqual([{ date: day(-3), text: 'hills, tough' }])
  expect((await listArchived(ctx)).map((h) => h.name)).toEqual(['Old'])

  // Importing the same file again adds nothing.
  sheet = await openBackup(page)
  await sheet.getByLabel('Backup file').setInputFiles(file)
  await sheet.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(sheet.getByRole('status').filter({ hasText: 'Imported' })).toContainText('Imported 0 habits')
  await expect(sheet.getByRole('status').filter({ hasText: 'Imported' })).toContainText('Already here, skipped: Run, Old.')
  expect((await listHabits(ctx)).length).toBe(1)
})

test('a file that is not a backup is refused, and nothing changes', async ({ page, ctx }, info) => {
  await createHabit(ctx, { name: 'Mine' })
  await page.goto('/')
  const sheet = await openBackup(page)
  const notJson = info.outputPath('notes.txt')
  fs.writeFileSync(notJson, 'hello')
  await sheet.getByLabel('Backup file').setInputFiles(notJson)
  await expect(sheet.getByRole('alert')).toContainText('isn’t an Eos backup')

  // Right shape, bad content → the server refuses the whole file.
  const bad = info.outputPath('bad.json')
  fs.writeFileSync(
    bad,
    JSON.stringify({
      format: 'eos-backup',
      version: 1,
      habits: [{ name: 'X', icon: 'x', color: 'red', started_on: day(-1) }],
    }),
  )
  await sheet.getByLabel('Backup file').setInputFiles(bad)
  await sheet.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(sheet.getByRole('alert')).toContainText('Nothing was imported')
  expect((await listHabits(ctx)).map((h) => h.name)).toEqual(['Mine'])
})
