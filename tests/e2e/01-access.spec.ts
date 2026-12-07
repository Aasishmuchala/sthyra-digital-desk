// Who reaches what: every page signed out, and as Admin, Manager and Member; who can sign in at all; and many
// requests at the same moment. Changes shared demo data only for a moment: Zoya Fernandes's access is switched off
// and back on (her sessions end; her password and everything else stay as seeded).
import type { Page } from '@playwright/test'
import { MONEY, expect, person, refusedSignIn, row, signIn, test, until, userId } from './fixtures'
import { BASE } from './env'

// Pages every signed-in person opens. Pages built by later tasks are added to their own specs.
const EVERYONE = ['/dashboard', '/design', '/notices', '/account']
const ADMIN_ONLY = ['/settings', '/settings/activity', '/settings/outbox']
// Signed out, the proxy sends every page to sign-in, built or not yet.
const LATER = ['/clients', '/enquiries', '/projects', '/tasks', '/team', '/calendar', '/settings/templates', '/projects/SD-26-011']

async function reaches(page: Page, path: string): Promise<void> {
  const res = await page.goto(path, { waitUntil: 'domcontentloaded' })
  expect(res?.status() ?? 0, `${path} answers`).toBeLessThan(400)
  expect(new URL(page.url()).pathname, `${path} stays put`).toBe(path.split('?')[0])
  await expect(page.locator('h1').first()).toBeVisible()
  // One design frame. A page that wraps itself in a second one resets every colour inside it to the default
  // design, so the design picked in Settings never shows there.
  expect(await page.locator('[data-theme]').count(), `${path} has one design frame`).toBe(1)
}
async function sentTo(page: Page, path: string, where: string): Promise<void> {
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  expect(new URL(page.url()).pathname, `${path} sends them to ${where}`).toBe(where)
}

test.describe('pages', () => {
  test('signed out, every page goes to sign-in', async ({ stranger }) => {
    const page = await stranger()
    for (const p of ['/', ...EVERYONE, ...ADMIN_ONLY, ...LATER, '/dashboard?x=1']) await sentTo(page, p, '/sign-in')
    await reaches(page, '/sign-in')
    await reaches(page, '/reset')
  })

  test('the Admin lands on the Dashboard and reaches every page, settings too', async ({ as }) => {
    const page = await as(person('admin'))
    expect(new URL(page.url()).pathname).toBe('/dashboard')
    for (const p of [...EVERYONE, ...ADMIN_ONLY]) await reaches(page, p)
    // The front door and sign-in send a signed-in person home.
    await sentTo(page, '/', '/dashboard')
    await sentTo(page, '/sign-in', '/dashboard')
  })

  test('each Manager lands on the Dashboard and is sent back there from settings', async ({ as }) => {
    for (const name of ['Meera', 'Kabir']) {
      const page = await as(person('manager', name))
      expect(new URL(page.url()).pathname).toBe('/dashboard')
      for (const p of EVERYONE) await reaches(page, p)
      for (const p of ADMIN_ONLY) await sentTo(page, p, '/dashboard')
    }
  })

  test('a Member lands on the Dashboard, is sent back there from settings, and sees no money', async ({ as }) => {
    for (const name of ['Zoya', 'Tara']) {
      const page = await as(person('member', name))
      expect(new URL(page.url()).pathname).toBe('/dashboard')
      for (const p of EVERYONE) {
        await reaches(page, p)
        const text = await page.locator('main').innerText()
        expect(text, `${p} as ${name}`).not.toContain('₹')
        for (const m of MONEY) expect(text, `${p} as ${name}`).not.toContain(m)
      }
      for (const p of ADMIN_ONLY) await sentTo(page, p, '/dashboard')
    }
  })
})

test.describe('signing in', () => {
  test('a wrong password, an unknown address and an unused invite sign nobody in', async ({ stranger }) => {
    const page = await stranger()
    const zoya = person('member', 'Zoya')
    await refusedSignIn(page, zoya.email, `${zoya.password}x`)
    await refusedSignIn(page, zoya.email.toUpperCase(), `${zoya.password}x`)
    await refusedSignIn(page, 'nobody.at.all@sthyradigital.example', zoya.password)
    // Aditi Bose has an invite she has not used: no password of hers opens the door yet.
    expect(await row('SELECT active, last_sign_in_at FROM users WHERE name = ?', 'Aditi Bose')).toEqual({ active: 1, last_sign_in_at: null })
    await refusedSignIn(page, 'aditi@sthyradigital.example', zoya.password)
    for (const p of ['/dashboard', '/account']) await sentTo(page, p, '/sign-in')
    // The address is not case-sensitive for the right password.
    await signIn(page, { email: zoya.email.toUpperCase(), password: zoya.password })
    expect(new URL(page.url()).pathname).toBe('/dashboard')
  })

  test('a person switched off cannot sign in, and can again once switched back on', async ({ as, stranger }) => {
    const zoya = person('member', 'Zoya')
    const id = await userId('Zoya Fernandes')
    const sessions = async () => (await row<{ n: number }>('SELECT count(*) AS n FROM sessions WHERE user_id = ?', id))!.n
    const active = async () => (await row<{ active: number }>('SELECT active FROM users WHERE id = ?', id))!.active
    const signedIn = await as(zoya)
    const admin = await as(person('admin'))
    const access = () => admin.getByRole('row').filter({ hasText: 'Zoya Fernandes' }).getByRole('button', { name: /^(On|Off)$/ })
    try {
      await admin.goto('/settings', { waitUntil: 'networkidle' })
      await expect(access()).toHaveText('On')
      await access().click()
      await until(active, (a) => a === 0, 'her access to be switched off')
      await expect(access()).toHaveText('Off')
      expect(await sessions(), 'her session ended').toBe(0)
      await sentTo(signedIn, '/dashboard', '/sign-in')
      await refusedSignIn(await stranger(), zoya.email, zoya.password)
      expect(await sessions()).toBe(0)
    } finally {
      await admin.goto('/settings', { waitUntil: 'networkidle' })
      if ((await active()) === 0) await access().click()
      await until(active, (a) => a === 1, 'her access to be switched back on')
    }
    await expect(access()).toHaveText('On')
    const back = await stranger()
    await signIn(back, zoya)
    expect(new URL(back.url()).pathname).toBe('/dashboard')
  })
})

// Found on the sister desk when it went live: pages opened at the same moment hung, because the database driver sent
// several queries down one connection at once and Supabase's pooler answered only the first. Against the local
// database this passes either way; run against a hosted one (DESK_TEST_URL) it is the proof.
test.describe('many people at the same moment', () => {
  test('forty visitors open the sign-in page at once and each gets it', async ({ playwright }) => {
    const api = await playwright.request.newContext({ baseURL: BASE })
    try {
      const out = await Promise.all(Array.from({ length: 40 }, () => api.get('/sign-in', { timeout: 30_000 }).then((r) => r.status(), () => 0)))
      expect(out.filter((s) => s !== 200), 'answers that were not 200').toEqual([])
    } finally {
      await api.dispose()
    }
  })

  test('one signed-in Admin asks for thirty pages at once and gets every one', async ({ as }) => {
    const page = await as(person('admin'))
    const paths = [...EVERYONE, ...ADMIN_ONLY]
    const out = await Promise.all(
      Array.from({ length: 30 }, (_, i) => paths[i % paths.length]).map((p) =>
        page.request.get(p, { timeout: 45_000, maxRedirects: 0 }).then((r) => `${p} ${r.status()}`, () => `${p} no answer`),
      ),
    )
    expect(out.filter((line) => !line.endsWith(' 200'))).toEqual([])
  })
})
