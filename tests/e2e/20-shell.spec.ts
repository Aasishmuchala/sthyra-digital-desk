// The top bar on every page (components/shell/Bars.tsx): each Level's menu, in order; the search form; the notices
// chip that carries the unread count; a new person in the Lavender design; no sideways scroll on a phone or a tablet;
// one line at 1280 px; Sign out. "Every nav link answers 200" waits for the eight screens: it is left out of runs with
// --grep-invert "needs every screen" until they land.
// Changes shared demo data: adds Rhea Shell-test (a Member) and, for a moment, three notices for Ishaan Rao, which it
// removes again. Ends one session of Farah Khan's (her own Sign out).
import type { Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { addPerson, expect, followSetPasswordLink, goodPassword, person, row, signIn, test, userId, write } from './fixtures'

const ADMIN_NAV = [
  ['Dashboard', '/dashboard'], ['Clients', '/clients'], ['Enquiries', '/enquiries'], ['Projects', '/projects'], ['Tasks', '/tasks'],
  ['Team', '/team'], ['Calendar', '/calendar'], ['Settings', '/settings'],
]
const MANAGER_NAV = [...ADMIN_NAV.slice(0, 7), ['Templates', '/settings/templates']]
const MEMBER_NAV = [['Dashboard', '/dashboard'], ['Projects', '/projects'], ['Tasks', '/tasks'], ['Team', '/team'], ['Calendar', '/calendar']]

const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' })
const noticesLink = (page: Page) => page.locator('a[href="/notices"]').first()
const unread = async (name: string) => (await row<{ n: number }>('SELECT count(*) AS n FROM notices WHERE user_id = ? AND read_at IS NULL', await userId(name)))!.n

/** The menu's links as [words, href], in order. textContent: some designs show the menu in capitals. */
async function navOf(page: Page): Promise<string[][]> {
  const links = mainNav(page).getByRole('link')
  const out: string[][] = []
  for (let i = 0; i < (await links.count()); i++) {
    const a = links.nth(i)
    out.push([((await a.textContent()) ?? '').trim(), (await a.getAttribute('href')) ?? ''])
  }
  return out
}

async function noSidewaysScroll(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/dashboard', { waitUntil: 'networkidle' })
  const { scroll, view } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: window.innerWidth }))
  expect(scroll, `no sideways scroll at ${width} px`).toBeLessThanOrEqual(view)
}

test('each Level sees exactly its menu, in order, with the current page marked', async ({ as }) => {
  for (const [who, nav] of [[person('admin'), ADMIN_NAV], [person('manager', 'Meera'), MANAGER_NAV], [person('member', 'Ananya'), MEMBER_NAV]] as const) {
    const page = await as(who)
    await page.goto('/dashboard', { waitUntil: 'networkidle' })
    expect(await navOf(page), who.name).toEqual(nav)
    await expect(mainNav(page).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
    await expect(mainNav(page).locator('[aria-current]')).toHaveCount(1)
    // The bar as the mock-up writes it: the mark home, 'Desk', and who is signed in.
    const bar = page.locator('header.bar')
    await expect(bar.locator('a.mark')).toHaveAttribute('href', '/dashboard')
    await expect(bar.locator('.side')).toHaveText('Desk')
    await expect(bar.locator('.who')).toContainText(`${who.name} · ${who.level === 'admin' ? 'Admin' : who.level === 'manager' ? 'Manager' : 'Member'}`)
    await expect(bar.getByRole('link', { name: 'Design', exact: true })).toHaveAttribute('href', '/design')
    await expect(bar.locator('.who')).toHaveAttribute('href', '/account')
  }
})

test('the search box is a GET form to /search with one input named q', async ({ as }) => {
  const admin = await as(person('admin'))
  const form = admin.getByRole('search')
  await expect(form).toHaveCount(1)
  await expect(form).toHaveAttribute('action', '/search')
  expect((await form.getAttribute('method'))?.toLowerCase()).toBe('get')
  const box = form.getByRole('searchbox', { name: 'Search clients, projects and tasks' })
  await expect(box).toHaveAttribute('name', 'q')
  await expect(box).toHaveAttribute('placeholder', 'Search')
  const member = await as(person('member', 'Tara'))
  await expect(member.getByRole('search').getByRole('searchbox', { name: 'Search projects and tasks' })).toHaveAttribute('name', 'q')
})

test('the notices chip carries the unread count, and the bar keeps its two parts whole at 1280 px', async ({ as }) => {
  const me = await userId('Ishaan Rao')
  const ids = [0, 1, 2].map(() => `shell-${randomBytes(6).toString('hex')}`)
  const before = await unread('Ishaan Rao')
  try {
    // No screen makes a notice on demand: three are put in by hand and taken out again below.
    for (const id of ids) {
      await write("INSERT INTO notices (id, user_id, at, kind, title, body, href) VALUES (?, ?, ?, 'test', 'A test notice', NULL, '/dashboard')", id, me, new Date().toISOString())
    }
    const n = before + 3
    const admin = await as(person('admin'))
    await admin.goto('/dashboard', { waitUntil: 'networkidle' })
    await expect(noticesLink(admin)).toHaveAccessibleName(new RegExp(`\\b${n}\\b`))
    await expect(noticesLink(admin)).toHaveText(`${n} notices`)
    await expect(noticesLink(admin)).toHaveClass(/\bchip\b/)
    await expect(noticesLink(admin)).not.toHaveClass(/\bmute\b/)

    // The widest bar there is (the Admin's menu, a count on the chip). In Lavender the mark, 'Desk' and the menu
    // alone take about 900 px and the mock-up's search, chip and name about 420 more, so at 1280 px the right-hand
    // row goes under the menu: each of the two stays on one line, nothing overlaps, and nothing scrolls sideways.
    for (const width of [1280, 1440]) {
      await admin.setViewportSize({ width, height: 900 })
      await admin.goto('/dashboard', { waitUntil: 'networkidle' })
      const lines = await admin.locator('header.bar').evaluate((bar) => {
        const at = (el: Element) => {
          const r = el.getBoundingClientRect()
          return { mid: Math.round(r.top + r.height / 2), left: Math.round(r.left), right: Math.round(r.right) }
        }
        return {
          first: [...bar.querySelectorAll(':scope > .mark, :scope > .side, :scope > .nav')].map(at),
          row: [...bar.querySelectorAll(':scope > .row > *')].map(at),
          scroll: document.documentElement.scrollWidth - window.innerWidth,
        }
      })
      for (const [name, parts] of [['mark, side and menu', lines.first], ['search, notices, name, Design, Sign out', lines.row]] as const) {
        const mids = parts.map((p) => p.mid)
        expect(Math.max(...mids) - Math.min(...mids), `${name} on one line at ${width} px: ${JSON.stringify(parts)}`).toBeLessThanOrEqual(8)
        for (let i = 1; i < parts.length; i++) expect(parts[i].left, `${name}: no overlap at ${width} px`).toBeGreaterThanOrEqual(parts[i - 1].right)
      }
      expect(lines.scroll, `no sideways scroll at ${width} px`).toBeLessThanOrEqual(0)
    }
  } finally {
    for (const id of ids) await write('DELETE FROM notices WHERE id = ?', id) // tidy: the three put in above
  }
})

test('a new person wears the Lavender design and has no count on the notices chip', async ({ as, browser, issues }) => {
  const admin = await as(person('admin'))
  const tag = randomBytes(3).toString('hex')
  const who = { name: 'Rhea Shell-test', email: `rhea.shell.${tag}@studio-test.example`, password: goodPassword() }
  const link = await addPerson(admin, { name: who.name, email: who.email, level: 'member' })
  const page = await followSetPasswordLink(browser, issues, link, who.password)
  try {
    await signIn(page, who)
    expect(new URL(page.url()).pathname).toBe('/dashboard')
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'lavender')
    expect((await row<{ n: number }>('SELECT count(*) AS n FROM notices n JOIN users u ON u.id = n.user_id WHERE u.email = ? AND n.read_at IS NULL', who.email))!.n).toBe(0)
    await expect(noticesLink(page)).toHaveText('Notices')
    await expect(noticesLink(page)).not.toHaveAccessibleName(/\d/)
    await expect(noticesLink(page)).toHaveClass(/\bmute\b/)
    expect(await navOf(page)).toEqual(MEMBER_NAV)
  } finally {
    await page.context().close()
  }
})

test('no sideways scroll on the Dashboard at 390 px and 820 px', async ({ as }) => {
  for (const who of [person('admin'), person('member', 'Zoya')]) {
    const page = await as(who)
    await noSidewaysScroll(page, 390)
    await noSidewaysScroll(page, 820)
  }
})

test('Sign out lands on sign-in', async ({ as }) => {
  const page = await as(person('member', 'Farah'))
  await Promise.all([
    page.waitForURL((u) => u.pathname === '/sign-in', { timeout: 15_000 }),
    page.locator('header.bar').getByRole('button', { name: 'Sign out' }).click(),
  ])
  // Signed out for real: the Dashboard sends them back to sign-in.
  await page.goto('/dashboard', { waitUntil: 'networkidle' })
  expect(new URL(page.url()).pathname).toBe('/sign-in')
})

test('every nav link answers 200 (needs every screen)', async ({ as }) => {
  for (const who of [person('admin'), person('manager', 'Meera'), person('member', 'Ananya')]) {
    const page = await as(who)
    for (const [, href] of await navOf(page)) {
      const res = await page.goto(href, { waitUntil: 'domcontentloaded' })
      expect(res?.status(), `${who.name}: ${href}`).toBe(200)
      expect(new URL(page.url()).pathname, `${who.name}: ${href} stays put`).toBe(href)
    }
  }
})
