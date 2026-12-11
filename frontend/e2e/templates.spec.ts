// Habit templates: one tap fills the whole form (name, icon, colour, goal,
// unit, period, days); every field stays editable; edit mode has none.
import { listHabits } from './api'
import { card, expect, expectNoHorizontalScroll, openDrawer, test } from './fixtures'

type Saved = { name: string; icon: string; color: string; target: number; period: string; unit: string | null; days: number[] }

test('a template fills the form, and it can still be changed', async ({ page, ctx }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New habit/ }).first().click()
  const form = page.getByRole('dialog', { name: 'New habit' })
  const templates = form.getByRole('group', { name: 'Templates' })
  await expect(templates.getByRole('button')).toHaveCount(12)
  await expectNoHorizontalScroll(page) // the row scrolls inside itself

  await templates.getByRole('button', { name: /Drink water/ }).click()
  await expect(templates.getByRole('button', { name: /Drink water/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(form.getByPlaceholder('Habit name')).toHaveValue('Drink water')
  await expect(form.getByRole('listbox', { name: 'times per period' }).getByRole('option', { selected: true })).toHaveText('8')
  await expect(form.getByPlaceholder('times')).toHaveValue('glasses')

  // Another template replaces it (weekly goal).
  await templates.getByRole('button', { name: /Work out/ }).click()
  await expect(templates.getByRole('button', { name: /Drink water/ })).toHaveAttribute('aria-pressed', 'false')
  await expect(form.getByPlaceholder('Habit name')).toHaveValue('Work out')
  await expect(form.getByRole('listbox', { name: 'times per period' }).getByRole('option', { selected: true })).toHaveText('3')
  await expect(form.getByPlaceholder('times')).toHaveValue('')

  // Change it by hand before saving.
  await form.getByPlaceholder('Habit name').fill('Gym')
  await form.getByRole('button', { name: 'Create habit' }).click()
  await expect(card(page, 'Gym')).toBeVisible()
  const saved = (await listHabits(ctx))[0] as unknown as Saved
  expect(saved).toMatchObject({ name: 'Gym', icon: '💪', color: '#f97316', target: 3, period: 'week', unit: null })
})

test('a template with weekdays only, and no templates when editing', async ({ page, ctx }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /New habit/ }).first().click()
  const form = page.getByRole('dialog', { name: 'New habit' })
  await form.getByRole('group', { name: 'Templates' }).getByRole('button', { name: /Deep work/ }).click()
  const days = form.getByRole('group', { name: 'Scheduled days' })
  await expect(days.getByRole('button', { pressed: true })).toHaveCount(5)
  await form.getByRole('button', { name: 'Create habit' }).click()
  await expect(card(page, 'Deep work')).toBeVisible()
  const saved = (await listHabits(ctx))[0] as unknown as Saved
  expect(saved).toMatchObject({ target: 2, unit: 'hours', period: 'day', days: [0, 1, 2, 3, 4] })

  await openDrawer(page, 'Deep work')
  await card(page, 'Deep work').getByRole('button', { name: 'Edit' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit habit' })
  await expect(edit.getByPlaceholder('Habit name')).toHaveValue('Deep work')
  await expect(edit.getByRole('group', { name: 'Templates' })).toHaveCount(0)
})
