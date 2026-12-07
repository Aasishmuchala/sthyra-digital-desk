// Who sees what, page by page. The Member under test is Zoya Fernandes (a freelancer on SD-26-011, and on the
// journey's Project once spec 30 has run); a second Member is Ananya Iyer (on SD-26-009, SD-26-011 and SD-26-014); the
// Manager is Kabir Sethi, or Meera Pillai where a step needs the Manager of SD-26-009 and SD-26-011; the Admin is Ishaan
// Rao. Who is on which Project is read from project_members, never assumed.
//   - Every page by full coverage: the table below lists every app/**/page.tsx with the Levels allowed and an address;
//     a first test walks the disk and fails on a page missing from it. For each Level and each page: allowed, 200 and
//     the screen's heading; refused, it ends on /dashboard; signed out, on /sign-in.
//   - Guessed addresses as Zoya: Projects she is not on are 404; every parameter that could widen a page shows nothing
//     of another Project (each beside the same address showing it to Meera); the Admin and Manager pages end on
//     /dashboard.
//   - Money, as Zoya and as Ananya: on every page they reach, neither the HTML nor the data the app sends on
//     navigation (the same address with `RSC: 1`) holds ₹ or a seeded figure. Kabir sees SD-26-011's ₹14,00,000.
//   - An archived Project, last: Meera archives SD-26-014 through its page; it is 404 to Zoya, a read-only record with
//     no money and no control to Ananya, gone from Tasks, the calendar and search for both of them, and offers Meera
//     "Restore project" and nothing else; then it is restored.
// Changes shared demo data, and puts it back: SD-26-009's task "Fix the bug list" is archived and restored (two activity
// rows), and SD-26-014 is archived and restored (two more activity rows). Nothing else is left behind.
import type { Page } from '@playwright/test'
import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { callAction, expect, MONEY, person, row, rows, test, until } from './fixtures'
import { ROOT } from './env'

test.describe.configure({ mode: 'serial' })

/** The seed's figures, and the journey's Agreed value (spec 30). */
const FIGURES = [...MONEY, '6,40,000']
const main = (page: Page) => page.locator('main')
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

// ---------------------------------------------------------------- the pages
type Who = 'admin' | 'manager' | 'member'
type Route = {
  /** The page file, from the project folder. */
  file: string
  /** The Levels that may open it; 'signed out' for the pages before sign-in. */
  allowed: Who[] | 'signed out'
  /** A concrete address (read when the test runs: an id comes from the database). */
  path?: () => Promise<string>
  /** Its <h1>. */
  heading?: string | RegExp
  /** For the signed-out pages: the specs that cover them. */
  covered?: string
}
const ALL: Who[] = ['admin', 'manager', 'member']
const STAFF: Who[] = ['admin', 'manager']
const at = (path: string) => async () => path
const clientId = async (name: string) => (await row<{ id: string }>('SELECT id FROM clients WHERE name = ?', name))!.id

const ROUTES: Route[] = [
  { file: 'app/page.tsx', allowed: 'signed out', covered: '01-access' },
  { file: 'app/sign-in/page.tsx', allowed: 'signed out', covered: '01-access, 10-lockout, 13-security' },
  { file: 'app/setup/page.tsx', allowed: 'signed out', covered: '07-setup' },
  { file: 'app/reset/page.tsx', allowed: 'signed out', covered: '09-reset' },
  { file: 'app/reset/[token]/page.tsx', allowed: 'signed out', covered: '09-reset' },
  { file: 'app/dashboard/page.tsx', allowed: ALL, path: at('/dashboard'), heading: 'Dashboard' },
  { file: 'app/projects/page.tsx', allowed: ALL, path: at('/projects'), heading: 'Projects' },
  { file: 'app/projects/[code]/page.tsx', allowed: ALL, path: at('/projects/SD-26-011'), heading: 'Brand and launch' },
  { file: 'app/tasks/page.tsx', allowed: ALL, path: at('/tasks'), heading: 'Tasks' },
  { file: 'app/team/page.tsx', allowed: ALL, path: at('/team'), heading: 'Team' },
  { file: 'app/calendar/page.tsx', allowed: ALL, path: at('/calendar'), heading: /^[A-Z][a-z]+ \d{4}$/ },
  { file: 'app/search/page.tsx', allowed: ALL, path: at('/search?q=Aranya'), heading: 'Search' },
  { file: 'app/notices/page.tsx', allowed: ALL, path: at('/notices'), heading: 'What has happened' },
  { file: 'app/account/page.tsx', allowed: ALL, path: at('/account'), heading: 'Your account' },
  { file: 'app/design/page.tsx', allowed: ALL, path: at('/design'), heading: 'Choose your design' },
  { file: 'app/clients/page.tsx', allowed: STAFF, path: at('/clients'), heading: 'Clients' },
  { file: 'app/clients/[id]/page.tsx', allowed: STAFF, path: async () => `/clients/${await clientId('Aranya Living')}`, heading: 'Aranya Living' },
  { file: 'app/enquiries/page.tsx', allowed: STAFF, path: at('/enquiries'), heading: 'Enquiries' },
  { file: 'app/settings/templates/page.tsx', allowed: STAFF, path: at('/settings/templates'), heading: 'Templates' },
  { file: 'app/settings/templates/[category]/page.tsx', allowed: STAFF, path: at('/settings/templates/website'), heading: 'Website' },
  { file: 'app/settings/page.tsx', allowed: ['admin'], path: at('/settings'), heading: 'How it looks and who sees what' },
  { file: 'app/settings/activity/page.tsx', allowed: ['admin'], path: at('/settings/activity'), heading: 'Who did what' },
  { file: 'app/settings/outbox/page.tsx', allowed: ['admin'], path: at('/settings/outbox'), heading: 'Emails from the desk' },
]

function pagesOnDisk(): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (f === 'page.tsx') out.push(relative(ROOT, p))
    }
  }
  walk(join(ROOT, 'app'))
  return out.sort()
}

/** Opens `path` and waits for where it ends; answers the status of the last answer and the address it ends on. */
async function open(page: Page, path: string): Promise<{ status: number; at: string }> {
  const r = await page.goto(path, { waitUntil: 'networkidle' })
  return { status: r?.status() ?? 0, at: new URL(page.url()).pathname }
}

// ---------------------------------------------------------------- what Zoya may not see
const projectsOf = async (name: string) =>
  (await rows<{ code: string }>('SELECT p.code FROM project_members m JOIN projects p ON p.id = m.project_id JOIN users u ON u.id = m.user_id WHERE u.name = ? ORDER BY p.code', name)).map((r) => r.code)
const isOn = async (name: string, code: string) => (await projectsOf(name)).includes(code)

/**
 * Words that belong only to Projects `name` is not on: their codes and names, the titles of their tasks that no
 * Project of theirs shares (Projects made from Templates repeat task names), and the names of the Clients none of
 * their Projects is for (a Member knows a Client only as the name on their own Projects).
 */
async function secretsOf(name: string): Promise<string[]> {
  const mine = await projectsOf(name)
  const others = await rows<{ code: string; name: string }>('SELECT code, name FROM projects ORDER BY code')
  const hidden = others.filter((p) => !mine.includes(p.code))
  const shown = new Set(others.filter((p) => mine.includes(p.code)).map((p) => p.name))
  const titles = await rows<{ title: string }>(
    `SELECT DISTINCT t.title FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE NOT (p.code = ANY(string_to_array(?, ',')))
        AND t.title NOT IN (SELECT t2.title FROM tasks t2 JOIN projects p2 ON p2.id = t2.project_id WHERE p2.code = ANY(string_to_array(?, ',')))
        AND length(t.title) >= 12`,
    mine.join(','),
    mine.join(','),
  )
  const clients = await rows<{ name: string }>(
    `SELECT c.name FROM clients c
      WHERE NOT EXISTS (SELECT 1 FROM projects p WHERE p.client_id = c.id AND p.code = ANY(string_to_array(?, ',')))`,
    mine.join(','),
  )
  return [
    ...hidden.map((p) => p.code),
    ...hidden.map((p) => p.name).filter((n) => !shown.has(n)),
    ...titles.map((t) => t.title),
    ...clients.map((c) => c.name),
  ]
}
/** The secrets a page holds, in its HTML (which carries the navigation data too). */
async function leaks(page: Page, secrets: string[], except: string[] = []): Promise<string[]> {
  const html = (await page.content()).replaceAll('&amp;', '&').replaceAll('&#x27;', "'")
  return secrets.filter((s) => !except.includes(s) && html.includes(s))
}
/** The Project codes a page links to. */
async function codesLinked(page: Page): Promise<string[]> {
  const hrefs = await main(page).locator('a[href^="/projects/SD-"]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))
  return [...new Set(hrefs.map((h) => /SD-\d{2}-\d{3}/.exec(h)?.[0] ?? ''))].filter(Boolean).sort()
}

// ---------------------------------------------------------------- the tests
test('coverage: every page on disk is in the table, and the table names only pages on disk', async () => {
  const listed = ROUTES.map((r) => r.file).sort()
  expect(pagesOnDisk(), 'app/**/page.tsx against the table').toEqual(listed)
})

for (const level of ['admin', 'manager', 'member'] as const) {
  test(`every page for ${level === 'admin' ? 'an Admin' : level === 'manager' ? 'a Manager' : 'a Member'}: allowed with its heading, else back to the Dashboard`, async ({ as }) => {
    test.setTimeout(120_000)
    const who = level === 'admin' ? person('admin') : level === 'manager' ? person('manager', 'Kabir') : person('member', 'Zoya')
    if (level === 'member') expect(await isOn(who.name, 'SD-26-011'), 'Zoya is on SD-26-011').toBe(true)
    const page = await as(who)
    for (const r of ROUTES.filter((x) => x.allowed !== 'signed out')) {
      const path = await r.path!()
      const got = await open(page, path)
      if ((r.allowed as Who[]).includes(level)) {
        expect(got, `${r.file} for ${who.name}`).toEqual({ status: 200, at: new URL(path, 'http://x').pathname })
        await expect(page.locator('h1').first(), `${r.file} heading`).toHaveText(r.heading!)
      } else {
        expect(got.at, `${r.file} for ${who.name} ends on the Dashboard`).toBe('/dashboard')
        await expect(page.locator('h1').first()).toHaveText('Dashboard')
      }
    }
  })
}

test('every page signed out ends on sign-in', async ({ stranger }) => {
  const page = await stranger()
  for (const r of ROUTES.filter((x) => x.allowed !== 'signed out')) {
    const got = await open(page, await r.path!())
    expect(got.at, `${r.file} signed out`).toBe('/sign-in')
  }
})

test('the pages before sign-in are covered by the foundation specs', async () => {
  const specs = readdirSync(join(ROOT, 'tests', 'e2e'))
  for (const r of ROUTES.filter((x) => x.allowed === 'signed out')) {
    expect(r.covered, r.file).toMatch(/^\d{2}-/)
    for (const name of r.covered!.split(', ')) expect(specs.filter((f) => f === `${name}.spec.ts`), `${r.file}: the spec ${name}`).toHaveLength(1)
  }
})

test('guessing addresses as Zoya: other Projects are 404 and the Admin and Manager pages end on the Dashboard', async ({ as }) => {
  test.setTimeout(120_000)
  for (const code of ['SD-26-009', 'SD-26-012', 'SD-26-014']) expect(await isOn('Zoya Fernandes', code), `Zoya is not on ${code}`).toBe(false)
  const meera = await as(person('manager', 'Meera'))
  const zoya = await as(person('member', 'Zoya'))
  for (const code of ['SD-26-009', 'SD-26-012']) {
    expect((await open(meera, `/projects/${code}`)).status, `${code} for Meera`).toBe(200)
    expect((await open(zoya, `/projects/${code}`)).status, `${code} for Zoya`).toBe(404)
  }
  const enquiry = (await row<{ id: string }>("SELECT id FROM enquiries WHERE title = 'Monthly social media'"))!.id
  const staffOnly = [
    '/clients', '/clients?archived=1', `/clients/${await clientId('Aranya Living')}`, '/enquiries', '/enquiries?archived=1', `/enquiries?e=${enquiry}`,
    '/settings', '/settings/templates', '/settings/templates/website', '/settings/activity', '/settings/outbox',
  ]
  for (const path of staffOnly) {
    if (!path.startsWith('/settings') || path.startsWith('/settings/templates')) {
      expect(await open(meera, path), `${path} for Meera`).toEqual({ status: 200, at: new URL(path, 'http://x').pathname })
    }
    expect((await open(zoya, path)).at, `${path} for Zoya`).toBe('/dashboard')
  }
})

test('guessing addresses as Zoya: no parameter widens a page to another Project', async ({ as }) => {
  test.setTimeout(180_000)
  const meera = await as(person('manager', 'Meera'))
  const zoya = await as(person('member', 'Zoya'))
  const mine = await projectsOf('Zoya Fernandes')
  const secrets = await secretsOf('Zoya Fernandes')
  const ids = {
    nikhil: (await row<{ id: string }>("SELECT id FROM users WHERE name = 'Nikhil Verma'"))!.id,
    meera: (await row<{ id: string }>("SELECT id FROM users WHERE name = 'Meera Pillai'"))!.id,
    northlight: await clientId('Northlight Clinics'),
    menu: (await row<{ id: string }>("SELECT d.id FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id WHERE p.code = 'SD-26-014' AND d.name = 'Menu system'"))!.id,
    cross: (await row<{ id: string }>("SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = 'SD-26-009' AND t.title = 'Cross-browser check on Safari and Firefox'"))!.id,
    bugs: (await row<{ id: string }>("SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = 'SD-26-009' AND t.title = 'Fix the bug list'"))!.id,
  }
  const CROSS = 'Cross-browser check on Safari and Firefox'

  // Each address: what Meera sees there (the proof it would show something), then that Zoya sees none of it.
  const pairs: { path: string; meera: string; zoya?: string[] }[] = [
    { path: '/projects?category=website', meera: 'SD-26-009' },
    { path: `/projects?client=${ids.northlight}`, meera: 'SD-26-009' },
    { path: `/projects?manager=${ids.meera}`, meera: 'SD-26-009' },
    { path: `/tasks?project=SD-26-009&view=list&due=all`, meera: CROSS, zoya: ['/tasks?project=SD-26-009'] },
    { path: `/tasks?who=${ids.nikhil}&view=list&due=all`, meera: CROSS, zoya: [`/tasks?who=${ids.nikhil}`] },
    { path: `/tasks?q=Cross-browser&view=list&due=all`, meera: CROSS, zoya: ['/tasks?q=Cross-browser'] },
    // Not "Fix the bug list": the Website Template gives that title to the journey's Project too, which Zoya is on.
    { path: `/team?p=${ids.nikhil}`, meera: CROSS },
    { path: '/calendar?project=SD-26-009&m=2026-12', meera: CROSS, zoya: ['/calendar?project=SD-26-009'] },
    { path: '/search?q=Northlight', meera: 'Northlight website' },
    { path: '/search?q=Northlight', meera: 'Northlight Clinics' },
    { path: '/search?q=Cross-browser', meera: CROSS },
  ]
  // What Meera is shown at each address is one of the secrets Zoya must not find there.
  for (const p of pairs) expect(secrets, `"${p.meera}" is a secret from Zoya`).toContain(p.meera)
  for (const p of pairs) {
    expect((await open(meera, p.path)).status, `${p.path} for Meera`).toBe(200)
    await expect(main(meera), `${p.path} shows Meera "${p.meera}"`).toContainText(p.meera)
    for (const path of [p.path, ...(p.zoya ?? [])]) {
      const got = await open(zoya, path)
      expect(got.status, `${path} for Zoya`).toBe(200)
      // The filter links repeat her own address, so a code she typed may come back to her; nothing else may.
      const typed = secrets.filter((s) => decodeURIComponent(path).includes(s))
      expect(await leaks(zoya, secrets, typed), `${path} for Zoya`).toEqual([])
      expect((await codesLinked(zoya)).filter((c) => !mine.includes(c)), `${path} links for Zoya`).toEqual([])
    }
  }
  // Team: none of Nikhil's tasks at all, not even those on her own Project.
  const nikhils = (await rows<{ title: string }>("SELECT t.title FROM tasks t JOIN users u ON u.id = t.assignee_id WHERE u.name = 'Nikhil Verma' AND t.archived_at IS NULL AND t.state <> 'done'")).map((r) => r.title)
  await open(meera, `/team?p=${ids.nikhil}`)
  await expect(main(meera)).toContainText('Set up staging and the theme')
  await open(zoya, `/team?p=${ids.nikhil}`)
  expect(nikhils.filter((t) => t.length >= 8), 'Nikhil has open tasks').not.toEqual([])
  for (const t of nikhils) await expect(main(zoya), `Zoya's /team?p=Nikhil shows "${t}"`).not.toContainText(t)

  // A task of SD-26-009 by its address: the panel for Meera, none for Zoya.
  await open(meera, `/tasks?t=${ids.cross}`)
  await expect(main(meera).locator('#task-detail')).toContainText(CROSS)
  await open(zoya, `/tasks?t=${ids.cross}`)
  await expect(main(zoya).locator('#task-detail')).toHaveCount(0)
  expect(await leaks(zoya, [CROSS])).toEqual([])

  // A Deliverable of SD-26-014 asked for on SD-26-011's page: its history for Meera on its own page, nothing for Zoya.
  await open(meera, `/projects/SD-26-014?d=${ids.menu}`)
  await expect(main(meera).getByRole('heading', { name: 'History of Menu system' })).toBeVisible()
  for (const who of [meera, zoya]) {
    await open(who, `/projects/SD-26-011?d=${ids.menu}`)
    await expect(main(who).getByRole('heading', { name: /^History of/ })).toHaveCount(0)
    expect(await leaks(who, ['Menu system'])).toEqual([])
  }
  // "Show archived" on her Project's page lists archived Workstreams for Meera only; another Cycle shows nothing more.
  await open(meera, '/projects/SD-26-011?archived=1')
  await expect(main(meera).getByRole('heading', { name: 'Archived workstreams' })).toBeVisible()
  for (const path of ['/projects/SD-26-011?archived=1', `/projects/SD-26-011?cycle=${lastMonth()}`, '/projects?archived=1']) {
    expect((await open(zoya, path)).status, path).toBe(200)
    await expect(main(zoya).getByRole('heading', { name: 'Archived workstreams' })).toHaveCount(0)
    expect(await leaks(zoya, secrets), `${path} for Zoya`).toEqual([])
    expect((await codesLinked(zoya)).filter((c) => !mine.includes(c)), `${path} links for Zoya`).toEqual([])
  }

  // An archived task of SD-26-009: Meera's archived list shows it, Zoya's does not. Put back at the end.
  const bugs = () => row<{ archived_at: string | null }>('SELECT archived_at FROM tasks WHERE id = ?', ids.bugs)
  expect((await callAction(meera, '/tasks', 'app/tasks/actions.ts', 'archiveTask', [ids.bugs])).text).toContain('"ok":true')
  try {
    await until(bugs, (t) => !!t?.archived_at, 'Fix the bug list archived')
    await open(meera, '/tasks?view=list&archived=1')
    await expect(main(meera)).toContainText('Fix the bug list')
    await open(zoya, '/tasks?view=list&archived=1')
    expect(await leaks(zoya, [...secrets, 'Fix the bug list'])).toEqual([])
  } finally {
    expect((await callAction(meera, '/tasks', 'app/tasks/actions.ts', 'restoreTask', [ids.bugs])).text).toContain('"ok":true')
    await until(bugs, (t) => t?.archived_at === null, 'Fix the bug list restored')
  }
})

/** The month before this one, as the Cycle parameter writes it. */
function lastMonth(): string {
  const [y, m] = today().split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/** No ₹ and no seeded figure in the page's HTML, nor in the data the app sends when navigating to it (`RSC: 1`). */
async function noMoney(page: Page, path: string): Promise<void> {
  const got = await open(page, path)
  expect(got.status, `${path}`).toBe(200)
  const html = await page.content()
  const heading = ((await page.locator('h1').first().textContent()) ?? '').trim()
  const flight = await page.request.get(path, { headers: { RSC: '1' } })
  expect(flight.status(), `${path} navigation data`).toBe(200)
  const data = await flight.text()
  // The navigation data is the page's own: it carries its heading.
  expect(data, `${path} navigation data holds the page`).toContain(heading)
  for (const [where, text] of [['HTML', html], ['navigation data', data]] as const) {
    expect(text.includes('₹') || text.includes('\\u20b9'), `${path} ${where} holds ₹`).toBe(false)
    expect(FIGURES.filter((f) => text.includes(f)), `${path} ${where} holds a figure`).toEqual([])
  }
}

test('money: no page a Member reaches, nor its navigation data, holds a figure; a Manager sees them', async ({ as }) => {
  test.setTimeout(180_000)
  const kabir = await as(person('manager', 'Kabir'))
  await open(kabir, '/projects/SD-26-011')
  await expect(main(kabir)).toContainText('₹14,00,000')
  expect((await open(kabir, '/settings')).at).toBe('/dashboard')
  for (const name of ['Zoya', 'Ananya']) {
    const who = person('member', name)
    const page = await as(who)
    const codes = await projectsOf(who.name)
    expect(codes.length, `${who.name}'s Projects`).toBeGreaterThan(0)
    const theirTask = (await row<{ id: string }>(
      'SELECT t.id FROM tasks t JOIN users u ON u.id = t.assignee_id JOIN projects p ON p.id = t.project_id WHERE u.name = ? AND t.archived_at IS NULL AND p.archived_at IS NULL ORDER BY t.title LIMIT 1',
      who.name,
    ))!.id
    const paths = ['/dashboard', '/projects', ...codes.map((c) => `/projects/${c}`), '/tasks', `/tasks?t=${theirTask}`, '/team', '/calendar', '/search?q=Aranya', '/notices', '/account', '/design']
    for (const path of paths) await noMoney(page, path)
    // The task panel is there: the absence above is of money, not of the panel.
    await open(page, `/tasks?t=${theirTask}`)
    await expect(main(page).locator('#task-detail')).toHaveCount(1)
  }
})

// ---------------------------------------------------------------- an archived Project, last
const KOKUM = 'SD-26-014'
const kokumRow = () => row<{ archived_at: string | null }>('SELECT archived_at FROM projects WHERE code = ?', KOKUM)
let kokumTask = ''
/** Every control inside <main> (links are not controls), by its name. */
const controls = async (page: Page) =>
  main(page).locator('button, select, input, textarea').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.textContent || e.getAttribute('name') || e.tagName).trim()))

/** What Tasks shows of SD-26-014, as spec 33 reads it: the panel of its task, and the "New task" dialog on it. */
async function tasksOf(page: Page) {
  await page.goto(`/tasks?t=${kokumTask}`, { waitUntil: 'networkidle' })
  const panel = await main(page).locator('#task-detail').count()
  await page.goto(`/tasks?new=1&project=${KOKUM}`, { waitUntil: 'networkidle' })
  const dialog = page.getByRole('dialog', { name: 'New task' })
  await expect(dialog).toBeVisible()
  return {
    panel,
    form: await dialog.getByLabel('Title', { exact: true }).count(),
    asks: await dialog.getByText('Choose the project first.', { exact: false }).count(),
    offered: await dialog.getByLabel('Project', { exact: true }).locator(`option[value="${KOKUM}"]`).count(),
  }
}
const SHOWN = { panel: 1, form: 1, asks: 0, offered: 1 }
const HIDDEN = { panel: 0, form: 0, asks: 1, offered: 0 }
/** Lists a person works from, where SD-26-014 shows while it is live. */
const LISTS = ['/tasks?view=list&due=all', '/calendar?m=2026-12', '/search?q=Kokum']
const mentions = async (page: Page, path: string) => {
  await open(page, path)
  const text = await main(page).innerText()
  return text.includes(KOKUM) || text.includes('Kokum rebrand')
}

test('an archived Project: 404 to a Member not on it, a record without money or controls to one on it, gone from every list', async ({ as }) => {
  test.setTimeout(240_000)
  expect(await isOn('Ananya Iyer', KOKUM), 'Ananya is on SD-26-014').toBe(true)
  expect(await isOn('Zoya Fernandes', KOKUM), 'Zoya is not on SD-26-014').toBe(false)
  expect(await kokumRow()).toEqual({ archived_at: null })
  kokumTask = (await row<{ id: string }>(
    "SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id JOIN users u ON u.id = t.assignee_id WHERE p.code = ? AND u.name = 'Ananya Iyer' AND t.archived_at IS NULL ORDER BY t.title LIMIT 1",
    KOKUM,
  ))!.id
  const meera = await as(person('manager', 'Meera'))
  const ananya = await as(person('member', 'Ananya'))
  const zoya = await as(person('member', 'Zoya'))

  // Live: both of them see it in Tasks and in every list; Meera's archived list does not have it.
  for (const who of [ananya, meera]) {
    expect(await tasksOf(who)).toEqual(SHOWN)
    for (const path of LISTS) expect(await mentions(who, path), `${path} shows SD-26-014 while live`).toBe(true)
  }
  await open(meera, '/projects?archived=1')
  expect(await codesLinked(meera)).not.toContain(KOKUM)

  // Meera archives it from its page.
  await open(meera, `/projects/${KOKUM}`)
  const about = main(meera).getByRole('region', { name: 'About', exact: true })
  await about.getByRole('button', { name: 'Archive project', exact: true }).click()
  await about.getByRole('button', { name: 'Yes, archive it', exact: true }).click()
  await until(kokumRow, (p) => !!p?.archived_at, 'SD-26-014 archived')
  try {
    // Zoya: nothing of it, archived list or not.
    const mine = await projectsOf('Zoya Fernandes')
    await open(meera, '/projects?archived=1')
    expect(await codesLinked(meera), "Meera's archived list").toContain(KOKUM)
    await open(zoya, '/projects?archived=1')
    expect((await codesLinked(zoya)).filter((c) => !mine.includes(c)), "Zoya's archived list").toEqual([])
    expect(await leaks(zoya, [KOKUM, 'Kokum rebrand'])).toEqual([])
    expect((await open(zoya, `/projects/${KOKUM}`)).status).toBe(404)

    // Ananya: the record, with no money and nothing to press.
    await noMoney(ananya, `/projects/${KOKUM}`)
    await expect(main(ananya)).toContainText('This project is archived.')
    await expect(main(ananya).getByRole('button', { name: 'Restore project' })).toHaveCount(0)
    expect(await controls(ananya), 'controls on the archived page for Ananya').toEqual([])

    // Meera: "Restore project" and nothing else, whatever the address asks for.
    const menu = (await row<{ id: string }>("SELECT d.id FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id WHERE p.code = ? AND d.name = 'Menu system'", KOKUM))!.id
    for (const q of ['', '?archived=1', `?d=${menu}`, `?cycle=${lastMonth()}`]) {
      expect((await open(meera, `/projects/${KOKUM}${q}`)).status).toBe(200)
      await expect(main(meera)).toContainText('This project is archived.')
      expect(await controls(meera), `controls on /projects/${KOKUM}${q} for Meera`).toEqual(['Restore project'])
    }

    // Tasks, the calendar and search: gone for both of them.
    for (const who of [ananya, meera]) {
      expect(await tasksOf(who)).toEqual(HIDDEN)
      for (const path of LISTS) expect(await mentions(who, path), `${path} shows SD-26-014 while archived`).toBe(false)
    }
  } finally {
    // Back as it was, through the screen.
    await open(meera, `/projects/${KOKUM}`)
    const restore = main(meera).getByRole('button', { name: 'Restore project', exact: true })
    if (await restore.count()) await restore.click()
    else await callAction(meera, `/projects/${KOKUM}`, 'app/projects/actions.ts', 'restoreProject', [(await row<{ id: string }>('SELECT id FROM projects WHERE code = ?', KOKUM))!.id])
    await until(kokumRow, (p) => p?.archived_at === null, 'SD-26-014 restored')
  }
  expect(await kokumRow()).toEqual({ archived_at: null })
  expect(await tasksOf(ananya)).toEqual(SHOWN)
})

