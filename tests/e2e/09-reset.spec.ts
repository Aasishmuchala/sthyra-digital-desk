// "Forgotten your password?": the same answer for a known and an unknown address, one held email for the known one,
// a new link voids the one before, a link works once, expired and used links show no form, and more than 3 asks an
// hour are quietly dropped.
// Changes shared demo data: adds Omar Siddiqui, whose password is the one reset here. The only spec that asks for
// reset links (the limit counts every ask from this machine). Steps run in order.
import type { Page } from '@playwright/test'
import { createHash, randomBytes } from 'node:crypto'
import { BASE } from './env'
import { addPerson, expect, followSetPasswordLink, goodPassword, person, refusedSignIn, resetPath, row, rows, signIn, test, userId, watch, write } from './fixtures'

test.describe.configure({ mode: 'serial' })

const OMAR = { name: 'Omar Siddiqui', email: 'omar.siddiqui@studio-test.example', password: '' }
const UNKNOWN = 'nobody.here@studio-test.example'
const resetMails = (email: string) =>
  rows<{ status: string; subject: string; text: string }>("SELECT status, subject, text FROM outbox WHERE to_email = ? AND kind = 'reset' ORDER BY at", email)

/** Asks for a link on /reset, reached from the sign-in page; answers what the page says back. */
async function ask(page: Page, email: string): Promise<string> {
  await page.goto('/sign-in', { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: 'Forgotten your password?' }).click()
  await page.waitForURL((u) => u.pathname === '/reset')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Send me a link' }).click()
  const answer = page.locator('main').getByRole('status')
  await expect(answer).toContainText('If that address has a login, we have sent it a link.')
  return answer.innerText()
}

let first = ''
let link = ''

test('a known and an unknown address get the same answer; only the known one gets an email, held in the outbox', async ({ as, stranger, browser, issues }) => {
  const admin = await as(person('admin'))
  OMAR.password = goodPassword()
  const joined = await followSetPasswordLink(browser, issues, await addPerson(admin, { name: OMAR.name, email: OMAR.email, level: 'member' }), OMAR.password)
  await joined.context().close()

  expect(await resetMails(OMAR.email)).toEqual([])
  const known = await ask(await stranger(), OMAR.email)
  const unknown = await ask(await stranger(), UNKNOWN)
  expect(unknown).toBe(known)

  const mails = await resetMails(OMAR.email)
  expect(mails).toHaveLength(1)
  expect(mails[0]).toMatchObject({ status: 'held', subject: 'Choose a new password for the Sthyra Digital desk' })
  expect(mails[0].text).not.toContain(OMAR.password)
  first = resetPath(mails[0].text)
  expect((await row<{ n: number }>('SELECT count(*) AS n FROM outbox WHERE to_email = ?', UNKNOWN))!.n).toBe(0)
})

test('asking again sends a new link and the first one no longer shows a form', async ({ stranger }) => {
  expect(first, 'the first test found the link').not.toBe('')
  const page = await stranger()
  await page.goto(first, { waitUntil: 'networkidle' })
  await expect(page.locator('#new-pass'), 'the first link works before the second is asked for').toBeVisible()

  await ask(await stranger(), OMAR.email) // the third ask from this machine: still under the limit
  const mails = await resetMails(OMAR.email)
  expect(mails).toHaveLength(2)
  link = resetPath(mails[1].text)
  expect(link).not.toBe(first)

  await page.goto(first, { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
  await expect(page.locator('#new-pass')).toHaveCount(0)
  await page.goto(link, { waitUntil: 'networkidle' })
  await expect(page.locator('#new-pass')).toBeVisible()
})

test('the link works once: a weak password is refused, a good one is saved, sessions end, and it then shows no form', async ({ as, stranger }) => {
  expect(link, 'the test above found the second link').not.toBe('')
  const signedIn = await as(OMAR)

  const page = await stranger()
  await page.goto(link, { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  await expect(page.locator('main')).toContainText(`For ${OMAR.email}.`)
  await page.getByLabel('New password').fill('1234567890')
  await page.getByLabel('The same again').fill('1234567890')
  await page.getByRole('button', { name: 'Save the new password' }).click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('That password is too easy to guess. Choose another.')

  const next = goodPassword()
  await page.getByLabel('New password').fill(next)
  await page.getByLabel('The same again').fill(next)
  await Promise.all([page.waitForURL((u) => u.pathname === '/sign-in'), page.getByRole('button', { name: 'Save the new password' }).click()])
  expect((await row<{ n: number }>('SELECT count(*) AS n FROM sessions WHERE user_id = ?', await userId(OMAR.name)))!.n, 'every session ended').toBe(0)
  await signedIn.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  expect(new URL(signedIn.url()).pathname).toBe('/sign-in')

  // The old password is refused; the new one works.
  await refusedSignIn(page, OMAR.email, OMAR.password)
  OMAR.password = next
  await signIn(page, OMAR)
  expect(new URL(page.url()).pathname).toBe('/dashboard')

  // Used: the same link shows no form.
  const again = await stranger()
  await again.goto(link, { waitUntil: 'networkidle' })
  await expect(again.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
  await expect(again.locator('#new-pass')).toHaveCount(0)
  await expect(again.getByRole('link', { name: 'Send me a new link' })).toBeVisible()
})

test('the link works without JavaScript too: the browser posts the form itself and the desk takes it', async ({ browser, issues, stranger }) => {
  // A live link made here, as the expired one below is: asking on /reset again would use up the hourly limit that the
  // last test counts. The database keeps only the sha256.
  const token = randomBytes(32).toString('base64url')
  await write(
    "INSERT INTO reset_tokens (id, user_id, kind, created_at, expires_at, used_at) VALUES (?, ?, 'reset', ?, ?, NULL)",
    createHash('sha256').update(token).digest('hex'), await userId(OMAR.name), new Date().toISOString(), new Date(Date.now() + 3_600_000).toISOString(),
  )
  // A browser of its own, without the Origin header the other tests' browsers add: the browser sends what it would.
  const ctx = await browser.newContext({ baseURL: BASE, javaScriptEnabled: false, viewport: { width: 1440, height: 900 } })
  try {
    const page = await ctx.newPage()
    watch(page, issues)
    await page.goto(`/reset/${token}`)
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
    await page.getByLabel('New password').fill('1234567890')
    await page.getByLabel('The same again').fill('1234567890')
    await Promise.all([page.waitForNavigation(), page.getByRole('button', { name: 'Save the new password' }).click()])
    await expect(page.locator('main').getByRole('alert')).toHaveText('That password is too easy to guess. Choose another.')

    const next = goodPassword()
    await page.getByLabel('New password').fill(next)
    await page.getByLabel('The same again').fill(next)
    await Promise.all([page.waitForURL((u) => u.pathname === '/sign-in'), page.getByRole('button', { name: 'Save the new password' }).click()])
    OMAR.password = next
    await signIn(await stranger(), OMAR)
  } finally {
    await ctx.close()
  }
})

test('an expired link shows no form', async ({ stranger }) => {
  // Links last an hour; one from yesterday is made here rather than waiting. The database keeps only the sha256.
  const token = randomBytes(32).toString('base64url')
  const day = 86_400_000
  await write(
    "INSERT INTO reset_tokens (id, user_id, kind, created_at, expires_at, used_at) VALUES (?, ?, 'reset', ?, ?, NULL)",
    createHash('sha256').update(token).digest('hex'), await userId(OMAR.name), new Date(Date.now() - day).toISOString(), new Date(Date.now() - day + 3_600_000).toISOString(),
  )
  const page = await stranger()
  await page.goto(`/reset/${token}`, { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
  await expect(page.locator('#new-pass')).toHaveCount(0)
  // A made-up token is the same.
  await page.goto(`/reset/${randomBytes(32).toString('base64url')}`, { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
})

test('more than 3 asks an hour are quietly dropped: the same answer, no email', async ({ stranger }) => {
  // Three asks were made above (two for Omar, one for the unknown address) and two emails sent. The fourth and
  // fifth get the same answer and send nothing.
  const meera = person('manager', 'Meera')
  expect(await resetMails(OMAR.email)).toHaveLength(2)
  await ask(await stranger(), OMAR.email)
  await ask(await stranger(), meera.email)
  expect(await resetMails(OMAR.email)).toHaveLength(2)
  expect(await resetMails(meera.email)).toEqual([])
  expect((await row<{ n: number }>('SELECT count(*) AS n FROM outbox WHERE to_email = ?', UNKNOWN))!.n).toBe(0)
})
