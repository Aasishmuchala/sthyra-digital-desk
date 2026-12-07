// Your account: changing your own password (a wrong current one and weak ones refused; success ends your other
// sessions), your details and the morning email, a person whose password someone else chose is held at
// /account?first=1 until they choose their own, and a set-password link clears that too.
// Changes shared demo data: adds Neha Joshi, whose password, details and flags are the only ones changed. Steps run in order.
import type { Page } from '@playwright/test'
import {
  addPerson, callAction, expect, followSetPasswordLink, goodPassword, person, refusedSignIn, resetPath, row, signIn, test, until, write,
} from './fixtures'
import { HOSTED } from './env'

test.describe.configure({ mode: 'serial' })

const NEHA = { name: 'Neha Joshi', email: 'neha.joshi@studio-test.example', password: '' }
const hashOf = async (email: string) => (await row<{ password_hash: string }>('SELECT password_hash FROM users WHERE email = ?', email))!.password_hash
const sessions = async (email: string) => (await row<{ n: number }>('SELECT count(*) AS n FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ?', email))!.n
const passwordForm = (page: Page) => page.getByRole('form', { name: 'Change your password' })

async function changeOwn(page: Page, current: string, next: string, again = next): Promise<void> {
  await page.getByLabel('Your current password').fill(current)
  await page.getByLabel('New password', { exact: true }).fill(next)
  await page.getByLabel('The new password again').fill(again)
  await page.getByRole('button', { name: 'Change my password' }).click()
}

test('Neha joins through Settings and chooses her password through her link', async ({ as, browser, issues }) => {
  const admin = await as(person('admin'))
  const link = await addPerson(admin, { name: NEHA.name, email: NEHA.email, level: 'member', departments: ['Marketing'] })
  NEHA.password = goodPassword()
  const page = await followSetPasswordLink(browser, issues, link, NEHA.password)
  await signIn(page, NEHA)
  expect(new URL(page.url()).pathname).toBe('/dashboard')
  await page.context().close()
})

test('change your password: a wrong current one and weak ones are refused; success ends your other sessions', async ({ as, stranger }) => {
  expect(NEHA.password, 'the test above added Neha').not.toBe('')
  const earlier = await sessions(NEHA.email)
  const here = await as(NEHA)
  const elsewhere = await as(NEHA)
  expect(await sessions(NEHA.email)).toBe(earlier + 2)
  const before = await hashOf(NEHA.email)

  await here.goto('/account', { waitUntil: 'networkidle' })
  await expect(here.getByRole('heading', { name: 'Your account' })).toBeVisible()
  await expect(here.locator('main')).toContainText(NEHA.email)
  await expect(here.locator('main')).toContainText('Member')
  const alert = passwordForm(here).getByRole('alert')
  await changeOwn(here, `${NEHA.password}x`, goodPassword())
  await expect(alert).toHaveText('Your current password is not right.')
  await changeOwn(here, NEHA.password, 'qwertyuiop')
  await expect(alert).toHaveText('That password is too easy to guess. Choose another.')
  await changeOwn(here, NEHA.password, 'neha.joshi.at.home')
  await expect(alert).toHaveText('Do not use your email address in your password.')
  await changeOwn(here, NEHA.password, goodPassword(), goodPassword())
  await expect(alert).toHaveText('The two new passwords are not the same.')
  expect(await hashOf(NEHA.email), 'nothing refused changed the password').toBe(before)
  expect(await sessions(NEHA.email)).toBe(earlier + 2)

  const next = goodPassword()
  await changeOwn(here, NEHA.password, next)
  await expect(passwordForm(here).getByRole('status')).toContainText('Your password is changed.')
  expect(await hashOf(NEHA.email)).not.toBe(before)
  expect(await row('SELECT must_change FROM users WHERE email = ?', NEHA.email)).toEqual({ must_change: 0 })
  expect(await sessions(NEHA.email), 'only this session is left').toBe(1)

  // This browser carries on; the other one is signed out.
  await here.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  expect(new URL(here.url()).pathname).toBe('/dashboard')
  await elsewhere.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  expect(new URL(elsewhere.url()).pathname).toBe('/sign-in')

  // The old password no longer opens the door; the new one does.
  const door = await stranger()
  await refusedSignIn(door, NEHA.email, NEHA.password)
  NEHA.password = next
  await signIn(door, NEHA)
  expect(new URL(door.url()).pathname).toBe('/dashboard')
})

test('"Sign out everywhere else" ends the other sessions and keeps this one', async ({ as }) => {
  const here = await as(NEHA)
  const other = await as(NEHA)
  expect(await sessions(NEHA.email)).toBeGreaterThanOrEqual(2)
  await here.goto('/account', { waitUntil: 'networkidle' })
  const form = here.getByRole('form', { name: 'Sign out everywhere else' })
  await form.getByRole('button', { name: 'Sign out everywhere else' }).click()
  await expect(form.getByRole('status')).toContainText('Signed out of')
  expect(await sessions(NEHA.email)).toBe(1)
  await other.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  expect(new URL(other.url()).pathname).toBe('/sign-in')
  await here.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  expect(new URL(here.url()).pathname).toBe('/dashboard')
})

test('your details and the morning email are your own to change', async ({ as }) => {
  const page = await as(NEHA)
  await page.goto('/account', { waitUntil: 'networkidle' })
  const details = page.getByRole('form', { name: 'Your details' })
  await details.getByLabel('Job line').fill('Content strategist')
  await details.getByLabel('Phone').fill('+91 98450 00000')
  await details.getByRole('button', { name: 'Save my details' }).click()
  await expect(details.getByRole('status')).toHaveText('Your details are saved.')
  expect(await row('SELECT name, job, phone FROM users WHERE email = ?', NEHA.email)).toEqual({ name: NEHA.name, job: 'Content strategist', phone: '+91 98450 00000' })
  // A blank name is refused.
  await details.getByLabel('Name').fill(' ')
  await details.getByRole('button', { name: 'Save my details' }).click()
  await expect(details.getByRole('alert')).toContainText('Give the person a name')
  expect(await row('SELECT name FROM users WHERE email = ?', NEHA.email)).toEqual({ name: NEHA.name })

  const morning = page.getByRole('form', { name: 'Morning email' })
  const box = morning.getByRole('checkbox')
  await expect(box).toBeChecked()
  await box.uncheck()
  await morning.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(morning.getByRole('status')).toHaveText('The morning email is off.')
  expect(await row('SELECT digest FROM users WHERE email = ?', NEHA.email)).toEqual({ digest: 0 })
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByRole('form', { name: 'Morning email' }).getByRole('checkbox')).not.toBeChecked()
  await page.getByRole('form', { name: 'Morning email' }).getByRole('checkbox').check()
  await page.getByRole('form', { name: 'Morning email' }).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('form', { name: 'Morning email' }).getByRole('status')).toHaveText('The morning email is on.')
  expect(await row('SELECT digest FROM users WHERE email = ?', NEHA.email)).toEqual({ digest: 1 })
})

test('a person whose password someone else chose is sent to /account?first=1 from every page until they choose one', async ({ as }) => {
  // No screen sets someone's password for them (lib/auth.ts setPasswordFor is not wired to one), so the flag it sets
  // is set here, as setPasswordFor would: the password stays the one Neha knows.
  expect(await write('UPDATE users SET must_change = 1 WHERE email = ?', NEHA.email)).toBe(1)

  const page = await as(NEHA)
  const atAccount = () => {
    const u = new URL(page.url())
    return `${u.pathname}${u.search}`
  }
  expect(atAccount(), 'signing in goes straight to the account page').toBe('/account?first=1')
  await expect(page.getByRole('heading', { name: 'Choose a new password first' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign out everywhere else' })).toHaveCount(0)
  for (const path of ['/', '/dashboard', '/design', '/notices', '/settings', '/settings/activity', '/settings/outbox']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' })
    expect(atAccount(), `${path} sends her to choose a password`).toBe('/account?first=1')
  }
  // Actions refuse her too, until she has chosen.
  // (A hosted desk's action ids are not known here, so there only the screen is checked; the direct call is tried on this Mac.)
  if (!HOSTED) expect((await callAction(page, '/design', 'app/design/actions.ts', 'chooseMyDesign', ['paper'])).text).toContain('You cannot do that.')
  expect(await row('SELECT theme FROM users WHERE email = ?', NEHA.email)).toEqual({ theme: 'lavender' })

  const own = goodPassword()
  await page.goto('/account?first=1', { waitUntil: 'networkidle' })
  await changeOwn(page, NEHA.password, own)
  await expect(passwordForm(page).getByRole('status')).toContainText('Your password is changed.')
  NEHA.password = own
  await until(async () => (await row<{ must_change: number }>('SELECT must_change FROM users WHERE email = ?', NEHA.email))!.must_change, (m) => m === 0, 'the flag to clear')
  await page.getByRole('link', { name: 'Carry on' }).click()
  await page.waitForURL((u) => u.pathname === '/dashboard')
  await page.goto('/design', { waitUntil: 'domcontentloaded' })
  expect(new URL(page.url()).pathname).toBe('/design')
})

test('finishing a set-password link clears the flag: the person goes straight to their own page', async ({ as, browser, issues }) => {
  // Set again as in the test above (as lib/auth.ts setPasswordFor would), then the Admin sends her a new link.
  expect(await write('UPDATE users SET must_change = 1 WHERE email = ?', NEHA.email)).toBe(1)
  const admin = await as(person('admin'))
  await admin.goto('/settings', { waitUntil: 'networkidle' })
  await admin.getByRole('row').filter({ hasText: NEHA.name }).getByRole('button', { name: 'Send a new set-password link' }).click()
  const shown = admin.getByRole('status').filter({ hasText: `Set-password link for ${NEHA.name}` })
  await expect(shown).toBeVisible()
  // The new link ends her old password at once.
  expect(await sessions(NEHA.email)).toBe(0)
  NEHA.password = goodPassword()
  const page = await followSetPasswordLink(browser, issues, resetPath(await shown.innerText()), NEHA.password)
  expect(await row('SELECT must_change FROM users WHERE email = ?', NEHA.email)).toEqual({ must_change: 0 })
  await signIn(page, NEHA)
  expect(new URL(page.url()).pathname).toBe('/dashboard')
})
