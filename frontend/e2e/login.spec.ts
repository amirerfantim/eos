// Sign-in: the gate, wrong password, sign out (and nothing left behind), an
// expired session that holds a check-in until you sign in again, password
// change, and an accessibility scan of the sign-in screen.
import { api, CLIENT_HEADERS, createHabit, EMAIL, listHabits, PASSWORD } from './api'
import { card, expect, scan, test } from './fixtures'
import type { Page } from '@playwright/test'

const email = (page: Page) => page.getByLabel('Email')
const password = (page: Page) => page.getByLabel('Password', { exact: true })
const signIn = (page: Page) => page.getByRole('button', { name: 'Sign in' })

async function fillLogin(page: Page, pw = PASSWORD) {
  await email(page).fill(EMAIL)
  await password(page).fill(pw)
  await signIn(page).click()
}

test.describe('signed out', () => {
  test.use({ signedIn: false })

  test('the app asks to sign in; a wrong password is refused; the right one opens it', async ({ page, ctx }) => {
    await createHabit(ctx, { name: 'Walk' })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(card(page, 'Walk')).toHaveCount(0)
    await expect(signIn(page)).toBeDisabled() // nothing typed yet

    await fillLogin(page, 'not the password')
    await expect(page.getByRole('alert')).toHaveText('Wrong email or password')
    await expect(password(page)).toHaveValue('not the password') // not wiped

    // Show / hide password.
    await page.getByRole('button', { name: 'Show password' }).click()
    await expect(password(page)).toHaveAttribute('type', 'text')
    await page.getByRole('button', { name: 'Hide password' }).click()
    await expect(password(page)).toHaveAttribute('type', 'password')

    await password(page).fill(PASSWORD)
    await password(page).press('Enter') // a real form: Enter submits
    await expect(card(page, 'Walk')).toBeVisible()

    // Stays signed in across a reload.
    await page.reload()
    await expect(card(page, 'Walk')).toBeVisible()
  })

  for (const theme of ['dark', 'light'] as const) {
    test(`sign-in screen has no serious accessibility problems (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('eos-theme', t), theme)
      await page.goto('/')
      await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
      await scan(page, 'Sign in')
      await fillLogin(page, 'wrong password')
      await expect(page.getByRole('alert')).toBeVisible()
      await scan(page, 'Sign in (error)')
    })
  }
})

test('sign out: back to the sign-in screen, and no data stays on the device', async ({ page, ctx }) => {
  await createHabit(ctx, { name: 'Secret habit' })
  await page.goto('/')
  await expect(card(page, 'Secret habit')).toBeVisible()
  await page.waitForTimeout(1200) // let the cache save
  expect(await page.evaluate(() => localStorage.getItem('eos-cache') ?? '')).toContain('Secret habit')

  await page.getByRole('button', { name: /^Account/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Account' })
  await expect(sheet).toContainText(EMAIL)
  await sheet.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Account' })).toHaveCount(0)
  await page.waitForTimeout(1200)
  expect(await page.evaluate(() => localStorage.getItem('eos-cache') ?? '')).not.toContain('Secret habit')

  // The session is really gone (a reload doesn't bring the app back).
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  expect((await page.request.get('/api/v1/habits')).status()).toBe(401)
})

test('a check-in made after the session expired waits, and is saved after signing in', async ({ page, ctx }) => {
  const id = await createHabit(ctx, { name: 'Stretch' })
  await page.goto('/')
  await expect(card(page, 'Stretch')).toBeVisible()

  // The session ends behind the app's back (e.g. password changed elsewhere).
  await page.request.post('/api/v1/auth/logout', { headers: CLIENT_HEADERS })
  await card(page, 'Stretch').getByRole('button', { name: 'Mark done' }).click()

  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'waiting' })).toContainText(
    '1 change is waiting. It will be saved after you sign in.',
  )
  expect((await listHabits(ctx)).find((h) => h.id === id)?.done_today).toBe(false)

  // Even a reload before signing in keeps it.
  await page.waitForTimeout(1200) // let the cache save
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: 'waiting' })).toContainText('1 change is waiting')

  await fillLogin(page)
  await expect.poll(async () => (await listHabits(ctx)).find((h) => h.id === id)?.done_today).toBe(true)
  await expect(card(page, 'Stretch').getByRole('button', { name: 'Mark not done' })).toBeVisible()
})

test('change password: wrong current one refused, mismatch caught, other devices signed out', async ({ page, ctx }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Account/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Account' })
  const save = sheet.getByRole('button', { name: 'Change password' })
  const NEW = 'a brand new password'

  await sheet.getByLabel('Current password').fill('wrong')
  await sheet.getByLabel(/^New password/).fill(NEW)
  await sheet.getByLabel('Repeat new password').fill(NEW + 'x')
  await save.click()
  await expect(sheet.getByRole('alert')).toHaveText('The new passwords don’t match.')

  await sheet.getByLabel('Repeat new password').fill(NEW)
  await save.click()
  await expect(sheet.getByRole('alert')).toHaveText('Current password is wrong')

  await sheet.getByLabel('Current password').fill(PASSWORD)
  await save.click()
  await expect(sheet.getByRole('status')).toHaveText('Password changed. Your other devices are signed out.')
  await expect(sheet.getByLabel('Current password')).toHaveValue('')

  try {
    expect((await ctx.get('habits')).status()).toBe(401) // the other "device"
    expect((await page.request.get('/api/v1/habits')).status()).toBe(200) // this one stays
  } finally {
    // Put the test password back for the other tests.
    await page.request.post('/api/v1/auth/password', {
      headers: CLIENT_HEADERS,
      data: { current_password: NEW, new_password: PASSWORD },
    })
  }
  const again = await api() // signs in with the original password
  expect((await again.get('habits')).status()).toBe(200)
  await again.dispose()
})
