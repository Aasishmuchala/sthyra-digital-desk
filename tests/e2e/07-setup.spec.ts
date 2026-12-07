// A new installation: no people at all. This spec starts its own server on port 4218 (DESK_DEMO unset, its own
// data folder and Postgres database), first without DESK_SETUP_CODE (production refuses to set up) and then with one:
// the first visitor with the code makes the first Admin, who lands on the Dashboard in the Lavender design; after that
// /setup does not exist. Touches only that server's data.
import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, goodPassword, newSession, qOn, test } from './fixtures'
import { EMPTY_BASE, EMPTY_DATA_DIR, EMPTY_DB_NAME, EMPTY_DB_URL, EMPTY_PORT, HOSTED, ROOT } from './env'

test.skip(!!HOSTED, 'It starts its own empty desk on this machine, which a run against a hosted desk cannot do.')
test.describe.configure({ mode: 'serial' })

const CODE = 'blue-heron-setup-7731'
let server: ChildProcess | null = null

/** Starts the empty desk afresh (its data folder and its database, ddesk_testempty, are wiped), with or without a setup code, and waits for it. */
async function startEmpty(code: string | null): Promise<void> {
  await stopEmpty()
  const env: NodeJS.ProcessEnv = { ...process.env, DESK_TEST_EMPTY: '1', DESK_TEST_PORT: String(EMPTY_PORT), DESK_TEST_DATA_DIR: EMPTY_DATA_DIR, DESK_TEST_DB: EMPTY_DB_NAME }
  delete env.DESK_SETUP_CODE
  if (code) env.DESK_SETUP_CODE = code
  const child = spawn(process.execPath, [join(ROOT, 'tests', 'e2e', 'server.mjs')], { cwd: ROOT, env, stdio: 'ignore' })
  server = child
  const end = Date.now() + 60_000
  for (;;) {
    if (child.exitCode !== null) throw new Error(`The empty test server stopped at start (code ${child.exitCode}).`)
    try {
      // Not /setup: the first visit must be the test's own. /api/health opens the database without adding anyone.
      if ((await fetch(`${EMPTY_BASE}/api/health`)).status === 200) return
    } catch {
      // not up yet
    }
    if (Date.now() > end) throw new Error('The empty test server did not start within a minute.')
    await new Promise((r) => setTimeout(r, 250))
  }
}

async function stopEmpty(): Promise<void> {
  const child = server
  server = null
  if (!child || child.exitCode !== null) return
  const gone = new Promise((r) => child.once('exit', r))
  child.kill('SIGTERM')
  await gone
  // Wait for the port to be free before anything starts on it again.
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(`${EMPTY_BASE}/api/health`)
    } catch {
      return
    }
    await new Promise((r) => setTimeout(r, 250))
  }
}

test.afterAll(stopEmpty)

const users = () =>
  qOn<{ email: string; name: string; level: string; active: number; must_change: number; theme: string }>(
    EMPTY_DB_URL, 'SELECT email, name, level, active, must_change, theme FROM users',
  )

const OWNER = { name: 'Lalitha Iyer', email: 'lalitha@new-desk.example', password: goodPassword() }

test('in production with no DESK_SETUP_CODE, /setup refuses with a sentence and shows no form', async ({ browser, issues }) => {
  test.setTimeout(120_000)
  await startEmpty(null)
  expect(await users()).toEqual([])
  const page = await newSession(browser, issues, undefined, EMPTY_BASE)
  try {
    await page.goto('/', { waitUntil: 'networkidle' })
    expect(new URL(page.url()).pathname, 'the front door leads to set-up').toBe('/setup')
    // So does sign-in, while there is nobody to sign in.
    await page.goto('/sign-in', { waitUntil: 'networkidle' })
    expect(new URL(page.url()).pathname).toBe('/setup')
    await expect(page.locator('main').getByRole('alert')).toContainText('This desk is not ready to set up yet. The owner sets DESK_SETUP_CODE')
    await expect(page.getByLabel('Your name')).toHaveCount(0)
    expect(await users()).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('with the setup code, the first visitor makes the first Admin and lands on the Dashboard in Lavender', async ({ browser, issues }) => {
  test.setTimeout(120_000)
  await startEmpty(CODE)
  expect(await users(), 'the empty server starts with nobody').toEqual([])
  const page = await newSession(browser, issues, undefined, EMPTY_BASE)
  // A second visitor has the form open at the same moment; they lose the race below.
  const late = await newSession(browser, issues, undefined, EMPTY_BASE)
  try {
    await page.goto('/', { waitUntil: 'networkidle' })
    expect(new URL(page.url()).pathname, 'the front door leads to set-up').toBe('/setup')
    await late.goto('/setup', { waitUntil: 'networkidle' })

    const fill = async (p: Page, pass: string, again = pass, code = CODE) => {
      await p.getByLabel('Setup code').fill(code)
      await p.getByLabel('Your name').fill(OWNER.name)
      await p.getByLabel('Email').fill(OWNER.email)
      await p.getByLabel('Password', { exact: true }).fill(pass)
      await p.getByLabel('The same password again').fill(again)
      await p.getByRole('button', { name: 'Make my admin login' }).click()
    }
    const alert = page.locator('main').getByRole('alert')
    // A wrong code, a common password, two different passwords and one made of the name are refused; nobody is made.
    await fill(page, OWNER.password, OWNER.password, `${CODE}-wrong`)
    await expect(alert).toHaveText('That setup code is not right.')
    await fill(page, 'password123')
    await expect(alert).toContainText('That password is too easy to guess.')
    await fill(page, OWNER.password, `${OWNER.password}x`)
    await expect(alert).toContainText('The two passwords are not the same.')
    await fill(page, 'lalitha-iyer-2026')
    await expect(alert).toContainText('Do not use your')
    expect(await users()).toEqual([])

    await Promise.all([page.waitForURL((u) => u.pathname === '/dashboard', { timeout: 15_000 }), fill(page, OWNER.password)])
    await page.waitForLoadState('networkidle')
    expect(await users()).toEqual([{ email: OWNER.email, name: OWNER.name, level: 'admin', active: 1, must_change: 0, theme: 'lavender' }])
    await expect(page.locator('h1').first()).toBeVisible()
    await expect(page.locator('[data-theme]').first()).toHaveAttribute('data-theme', 'lavender')

    // The one who was too late is told so, and no second Admin is made.
    await fill(late, goodPassword())
    await expect(late.locator('main').getByRole('alert')).toContainText('This desk already has its first admin. Sign in instead.')
    expect(await users()).toHaveLength(1)
  } finally {
    await page.context().close()
    await late.context().close()
  }
})

test('once someone exists, /setup is not found and the front door is sign-in', async ({ browser, issues }) => {
  expect(await users(), 'the test above made the Admin').toHaveLength(1)
  const stranger = await newSession(browser, issues, undefined, EMPTY_BASE)
  try {
    expect((await stranger.goto('/setup', { waitUntil: 'domcontentloaded' }))?.status()).toBe(404)
    await stranger.goto('/', { waitUntil: 'domcontentloaded' })
    expect(new URL(stranger.url()).pathname).toBe('/sign-in')
  } finally {
    await stranger.context().close()
  }
  // The Admin signs in with the password chosen at set-up; /setup is not found for them either.
  const admin = await newSession(browser, issues, OWNER, EMPTY_BASE)
  try {
    expect(new URL(admin.url()).pathname).toBe('/dashboard')
    await expect(admin.locator('[data-theme]').first()).toHaveAttribute('data-theme', 'lavender')
    expect((await admin.goto('/setup', { waitUntil: 'domcontentloaded' }))?.status()).toBe(404)
    await admin.goto('/settings', { waitUntil: 'domcontentloaded' })
    expect(new URL(admin.url()).pathname, 'the first Admin has settings').toBe('/settings')
  } finally {
    await admin.context().close()
  }
})
