// What every browser spec shares: demo people, signing in (ONE helper, so sign-in changes are made here only),
// adding a person through Settings and following their set-your-password link, Postgres queries (reads, plus a few
// deliberate writes), calling a server action the way a browser would, a real mouse drag, and a check that fails the
// test on any page error, console error or 5xx answer.
import { test as base, expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'
import postgres from 'postgres'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { APP_DIR, BASE, DATA_DIR, DB_URL, DIST, HOSTED } from './env'

export { expect }

// ---------------------------------------------------------------- people
export type Level = 'admin' | 'manager' | 'member' | 'client'
export type Person = { name: string; email: string; level: Level; password: string }

let peopleCache: Person[] | null = null
/** The demo people who can sign in (accounts.json: 10 of the 11 seeded; Aditi Bose has only an unused invite). */
export function people(): Person[] {
  if (!peopleCache) peopleCache = (JSON.parse(readFileSync(join(DATA_DIR, 'accounts.json'), 'utf8')) as { people: Person[] }).people
  return peopleCache
}
/**
 * A demo person by Level, and by the start of their name when given ('Meera', 'Zoya'). The demo desk: Ishaan Rao
 * (Admin); Meera Pillai and Kabir Sethi (Managers); Members Ananya Iyer, Nikhil Verma, Tara Menon, Rohan Das,
 * Dev Malhotra, Farah Khan and Zoya Fernandes (a freelancer on SD-26-011 only). Emails are <first name>@sthyradigital.example.
 */
export function person(level: Level, name?: string): Person {
  const p = people().find((x) => x.level === level && (!name || x.name.startsWith(name)))
  if (!p) throw new Error(`No demo ${level}${name ? ` called ${name}` : ''}.`)
  return p
}

/**
 * The seed's money figures as the screens write them (Indian grouping, no ₹): the ten Projects' Agreed values, the
 * Enquiries' Expected values, and the open Expected value (one-time and a month). A Member's page shows none of them.
 */
export const MONEY = ['7,50,000', '14,00,000', '2,10,000', '5,50,000', '9,50,000', '4,50,000', '5,00,000', '3,80,000', '6,20,000', '2,40,000', '9,00,000', '6,50,000', '1,20,000', '2,00,000', '8,00,000', '15,50,000', '3,20,000']

// ---------------------------------------------------------------- the database
// The test server's own Postgres database (tests/e2e/server.mjs empties it at every start). Queries take `?`
// placeholders as lib/db.ts does; whole numbers and decimals (count(*) included) come back as JavaScript numbers;
// 0/1 flags stay 0/1. Every helper is async: await it.
type Param = string | number | boolean | null
const asNumber = (oid: number) => ({ to: oid, from: [oid], serialize: (v: unknown) => String(v), parse: (v: string) => Number(v) })
const pools = new Map<string, postgres.Sql>()
function pg(url: string): postgres.Sql {
  let sql = pools.get(url)
  if (!sql) {
    // max_pipeline 1, as lib/db.ts: a hosted pooler never answers queries sent behind another on one connection.
    sql = postgres(url, { max: 2, max_pipeline: 1, idle_timeout: 5, prepare: false, onnotice: () => {}, types: { int8: asNumber(20), numeric: asNumber(1700) } })
    pools.set(url, sql)
  }
  return sql
}
/** `?` → $1, $2 ... (not inside 'quoted text'), as lib/db.ts turns them. */
function toPg(sql: string): string {
  let out = ''
  let n = 0
  let quoted = false
  for (const c of sql) {
    if (c === "'") quoted = !quoted
    out += c === '?' && !quoted ? `$${++n}` : c
  }
  return out
}
/** Every row of a query on a test database (`url`: the demo desk's unless given, e.g. EMPTY_DB_URL). */
export async function qOn<T = Record<string, unknown>>(url: string, query: string, ...params: Param[]): Promise<T[]> {
  return (await pg(url).unsafe(toPg(query), params as never[])).map((r) => ({ ...r })) as T[]
}
/** Every row of a query on the demo desk's database. */
export async function rows<T = Record<string, unknown>>(query: string, ...params: Param[]): Promise<T[]> {
  return qOn<T>(DB_URL, query, ...params)
}
/** The first row, or undefined. */
export async function row<T = Record<string, unknown>>(query: string, ...params: Param[]): Promise<T | undefined> {
  return (await rows<T>(query, ...params))[0]
}
/**
 * Changes a row behind the app's back. Only for what no screen offers (a password someone else set, an expired link)
 * or to tidy up after a test; say why at each use. Answers how many rows it touched.
 */
export async function write(query: string, ...params: Param[]): Promise<number> {
  return (await pg(DB_URL).unsafe(toPg(query), params as never[])).count ?? 0
}
export const userId = async (name: string) => (await row<{ id: string }>('SELECT id FROM users WHERE name = ?', name))!.id
export const projectId = async (code: string) => (await row<{ id: string }>('SELECT id FROM projects WHERE code = ?', code))!.id

/** Waits until a database check holds (server actions save behind the screen). `read` may be async. */
export async function until<T>(read: () => T | Promise<T>, ok: (v: T) => boolean, what: string, ms = 8000): Promise<T> {
  const end = Date.now() + ms
  let v = await read()
  while (!ok(v)) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}; last value: ${JSON.stringify(v)}`)
    await new Promise((r) => setTimeout(r, 100))
    v = await read()
  }
  return v
}

// ---------------------------------------------------------------- watching for problems
export function watch(page: Page, issues: string[]): void {
  const at = () => {
    try {
      return new URL(page.url()).pathname
    } catch {
      return page.url()
    }
  }
  page.on('pageerror', (e) => issues.push(`page error on ${at()}: ${String(e.message).split('\n')[0]}`))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    // Opening a page that answers 404 on purpose (/setup once someone exists) logs the 404 of the page itself.
    if (/status of 404/.test(m.text()) && m.location().url === page.url()) return
    // A look-ahead of a page not built yet, stopped by quietPrefetch below.
    if (stopped.get(page.context())?.has(m.location().url)) return
    issues.push(`console error on ${at()}: ${m.text().split('\n')[0]}`)
  })
  page.on('response', (r) => {
    if (r.status() >= 500) issues.push(`HTTP ${r.status()} for ${new URL(r.url()).pathname}`)
  })
}

/** Fonts come from Google; answer them locally so a slow or missing network never fails a test. */
async function quietFonts(ctx: BrowserContext): Promise<void> {
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }))
}

/** Per browser: the look-aheads quietPrefetch stopped, so watch() does not count them as console errors. */
const stopped = new WeakMap<BrowserContext, Set<string>>()
/**
 * Next fetches the page behind each link on screen before anyone clicks it (a request with `Next-Router-Prefetch`).
 * A link to a page a later task builds answers 404 until then, and Next leaves that answer unread, so the browser never
 * reaches "network idle" and every `waitUntil: 'networkidle'` waits out its time limit. Such look-aheads are stopped
 * here. Nothing else changes: a click on that link still goes to the server, and the spec that clicks it sees the 404.
 */
async function quietPrefetch(ctx: BrowserContext): Promise<void> {
  const seen = new Set<string>()
  stopped.set(ctx, seen)
  await ctx.route(/[?&]_rsc=/, async (route) => {
    const req = route.request()
    // A test may end while a look-ahead is still in the air: the browser is closing and there is nobody to answer.
    const gone = () => undefined
    if (!req.headers()['next-router-prefetch']) return route.continue().catch(gone)
    const res = await route.fetch().catch(() => null)
    if (res && res.status() !== 404) return route.fulfill({ response: res }).catch(gone)
    seen.add(req.url())
    return route.abort('aborted').catch(gone)
  })
}

// ---------------------------------------------------------------- signing in
/** Signs a person in through the one sign-in form, and waits for the page they land on. */
export async function signIn(page: Page, who: Pick<Person, 'email' | 'password'>): Promise<void> {
  await page.goto('/sign-in', { waitUntil: 'networkidle' })
  await page.getByLabel('Email', { exact: true }).fill(who.email)
  await page.getByLabel('Password', { exact: true }).fill(who.password)
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 15_000 }),
    page.getByLabel('Password', { exact: true }).press('Enter'),
  ])
  await page.waitForLoadState('networkidle')
}

/** Tries to sign in and expects to be refused with the one answer every failure gets. Stays on /sign-in. */
export async function refusedSignIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/sign-in', { waitUntil: 'networkidle' })
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Password', { exact: true }).press('Enter')
  // Inside <main>: Next's route announcer is an alert too.
  await expect(page.locator('main').getByRole('alert')).toContainText('That email and password do not match.')
  expect(new URL(page.url()).pathname).toBe('/sign-in')
}

/** A password that passes lib/password.ts and is new every time. */
export function goodPassword(): string {
  return `Kettle-${randomBytes(5).toString('hex')}-river`
}

/** The '/reset/<token>' path inside a link shown on a page or kept in an email. */
export function resetPath(text: string): string {
  const m = /\/reset\/([A-Za-z0-9_-]{20,100})/.exec(text)
  if (!m) throw new Error(`No set-password link in: ${text.slice(0, 200)}`)
  return `/reset/${m[1]}`
}

/**
 * Adds a person as the Admin does, on /settings (`admin` is an Admin's page), with a Level and Departments
 * ('Creative', 'Marketing', 'Development'). Answers the set-password link the page shows once.
 */
export async function addPerson(
  admin: Page,
  p: { name: string; email: string; level?: Exclude<Level, 'client'>; job?: string; phone?: string; departments?: string[] },
): Promise<string> {
  await admin.goto('/settings', { waitUntil: 'networkidle' })
  await admin.getByRole('button', { name: 'Add a person' }).click()
  await admin.getByLabel('Name', { exact: true }).fill(p.name)
  await admin.getByLabel('Email', { exact: true }).fill(p.email)
  if (p.job) await admin.getByLabel('Work', { exact: true }).fill(p.job)
  if (p.phone) await admin.getByLabel('Phone', { exact: true }).fill(p.phone)
  await admin.getByLabel('Level', { exact: true }).selectOption(p.level ?? 'member')
  for (const d of p.departments ?? []) await admin.getByRole('group', { name: 'Departments' }).getByLabel(d, { exact: true }).check()
  await admin.getByRole('button', { name: 'Add person' }).click()
  const shown = admin.getByRole('status').filter({ hasText: `Set-password link for ${p.name}` })
  await expect(shown).toBeVisible()
  return resetPath(await shown.innerText())
}

/**
 * Opens a set-your-password link in a fresh browser (the person's own, not the one that made the link), chooses
 * `password` and lands on sign-in. Answers that browser's page, signed out.
 */
export async function followSetPasswordLink(browser: Browser, issues: string[], link: string, password: string): Promise<Page> {
  const page = await newSession(browser, issues)
  await page.goto(resetPath(link), { waitUntil: 'networkidle' })
  await page.locator('#new-pass').fill(password)
  await page.locator('#new-pass-again').fill(password)
  await Promise.all([
    page.waitForURL((u) => u.pathname === '/sign-in', { timeout: 15_000 }),
    page.locator('#new-pass-again').press('Enter'),
  ])
  await page.waitForLoadState('networkidle')
  return page
}

/** A new browser, signed in as `who` when given. `base` is the desk it talks to (the demo desk unless said). */
export async function newSession(browser: Browser, issues: string[], who?: Pick<Person, 'email' | 'password'>, base = BASE): Promise<Page> {
  // Every request the page makes, page.request included, says it comes from the desk itself: the desk refuses
  // anything that changes something without that Origin (lib/security/headers.ts). 13-security checks the refusal.
  const ctx = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { Origin: base } })
  await quietFonts(ctx)
  await quietPrefetch(ctx)
  const page = await ctx.newPage()
  watch(page, issues)
  if (who) await signIn(page, who)
  return page
}

type Fixtures = {
  /** Problems seen on any page of the test; the test fails when there are any. */
  issues: string[]
  /** A new browser signed in as this person; closed after the test. */
  as: (who: Pick<Person, 'email' | 'password'>) => Promise<Page>
  /** A new browser nobody is signed in to. */
  stranger: () => Promise<Page>
}

export const test = base.extend<Fixtures>({
  issues: [
    async ({}, use) => {
      const list: string[] = []
      await use(list)
      expect([...new Set(list)], 'page errors, console errors or 5xx answers').toEqual([])
    },
    { auto: true },
  ],
  as: async ({ browser, issues }, use) => {
    const opened: Page[] = []
    await use(async (who) => {
      const page = await newSession(browser, issues, who)
      opened.push(page)
      return page
    })
    for (const p of opened) await p.context().close()
  },
  stranger: async ({ browser, issues }, use) => {
    const opened: Page[] = []
    await use(async () => {
      const page = await newSession(browser, issues)
      opened.push(page)
      return page
    })
    for (const p of opened) await p.context().close()
  },
})

// ---------------------------------------------------------------- server actions, called as the browser would
type Manifest = { node: Record<string, { filename: string; exportedName: string }> }
/**
 * A server action's id in the local build. A hosted desk's build is not here, so its ids are unknown: when hosted,
 * the calling test is skipped (call this inside a test only).
 */
export function actionId(file: string, name: string): string {
  if (HOSTED) test.skip(true, "The hosted desk's server-action ids are known only to its own build, which is not here.")
  const m = JSON.parse(readFileSync(join(APP_DIR, DIST, 'server', 'server-reference-manifest.json'), 'utf8')) as Manifest
  const hit = Object.entries(m.node).find(([, v]) => v.filename === file && v.exportedName === name)
  if (!hit) throw new Error(`No server action ${name} in ${file} in this build.`)
  return hit[0]
}
/**
 * Posts straight to a server action with the signed-in person's cookies, the way a tampered browser could.
 * `args` are the action's own arguments (plain JSON). Answers the HTTP status and the raw reply.
 */
export async function callAction(page: Page, path: string, file: string, name: string, args: unknown[]): Promise<{ status: number; text: string }> {
  const r = await page.request.post(path, {
    headers: { 'Next-Action': actionId(file, name), 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'text/x-component', Origin: BASE },
    data: JSON.stringify(args),
  })
  return { status: r.status(), text: await r.text() }
}

// ---------------------------------------------------------------- a real mouse drag
/**
 * Drags with the mouse in small steps, the way a hand does. Playwright's dragTo does not fire the drop on boards
 * like these; stepping the mouse does. `grip` is the part of the card to hold.
 */
export async function mouseDrag(page: Page, grip: Locator, lane: Locator): Promise<void> {
  await grip.scrollIntoViewIfNeeded()
  const g = (await grip.boundingBox())!
  const l = (await lane.boundingBox())!
  const x = g.x + Math.min(40, g.width / 2)
  const y = g.y + g.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y + 10, { steps: 4 })
  // Drop level with the card when the lane reaches that far (it may start above the screen), else near its foot.
  const dropY = Math.max(l.y + 20, Math.min(y, l.y + l.height - 20))
  await page.mouse.move(l.x + l.width / 2, dropY, { steps: 10 })
  await page.mouse.up()
}
