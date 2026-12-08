// Settings and designs: add a person with a Level and Departments (a set-your-password link shown once, that works
// once), change their Level and Departments (their session ends), switch their access off and on, the last Admin is
// protected; a person's own design is their own; a design picked in Settings and "one design for everyone".
// Changes shared demo data: adds Isha Bhat (a Manager by the end, design Glass). The Admin's own design, the studio
// design and the design mode are changed and put back to the demo's (Lavender, each person picks their own).
// Steps run in order.
import type { Page } from '@playwright/test'
import {
  addPerson, callAction, expect, followSetPasswordLink, goodPassword, person, refusedSignIn, row, rows, signIn, test, until, userId,
} from './fixtures'
import { HOSTED } from './env'

test.describe.configure({ mode: 'serial' })

const ISHA = { name: 'Isha Bhat', email: 'isha.bhat@studio-test.example', password: '' }
const sessions = async (id: string) => (await row<{ n: number }>('SELECT count(*) AS n FROM sessions WHERE user_id = ?', id))!.n
const userRow = (email: string) =>
  row<{ id: string; level: string; active: number; theme: string }>('SELECT id, level, active, theme FROM users WHERE email = ?', email)
const departmentsOf = async (email: string) =>
  (await rows<{ department: string }>('SELECT d.department FROM user_departments d JOIN users u ON u.id = d.user_id WHERE u.email = ? ORDER BY d.department', email)).map((r) => r.department)
/** The design a page wears (the one element carrying data-theme). */
const frame = (page: Page) => page.locator('[data-theme]').first()
const themeOf = async (page: Page, path: string) => {
  await page.goto(path, { waitUntil: 'networkidle' })
  return frame(page).getAttribute('data-theme')
}
const studio = async () => (await row<{ value: string }>("SELECT value FROM settings WHERE key = 'studio_theme'"))?.value
const mode = async () => (await row<{ value: string }>("SELECT value FROM settings WHERE key = 'design_mode'"))?.value ?? 'each'
const alertIn = (page: Page) => page.locator('main').getByRole('alert')

/** Puts the demo's design back: Lavender for the studio and the Admin, each person picking their own. */
async function demoDesign(admin: Page): Promise<void> {
  await admin.goto('/settings', { waitUntil: 'networkidle' })
  if ((await mode()) !== 'each') {
    await admin.getByRole('group', { name: 'Who chooses the design' }).getByRole('button', { name: 'Each person picks their own' }).click()
    await until(mode, (m) => m === 'each', 'the design mode to go back')
  }
  await admin.getByRole('button', { name: /^Lavender/ }).click()
  await until(studio, (s) => s === 'lavender', 'the studio design to go back')
  await until(async () => (await userRow(person('admin').email))!.theme, (t) => t === 'lavender', "the Admin's design to go back")
}

test('add a person with a Level and Departments: the link is shown once and works once', async ({ as, stranger, browser, issues }) => {
  const admin = await as(person('admin'))
  const link = await addPerson(admin, { name: ISHA.name, email: ISHA.email, job: 'Motion designer', level: 'member', departments: ['Creative', 'Development'] })
  await expect(admin.getByRole('status').filter({ hasText: `Set-password link for ${ISHA.name}` })).toContainText('It works once and for 7 days.')
  expect(await userRow(ISHA.email)).toMatchObject({ level: 'member', active: 1, theme: 'lavender' })
  expect(await departmentsOf(ISHA.email)).toEqual(['creative', 'development'])
  await expect(admin.getByLabel(`Creative for ${ISHA.name}`)).toBeChecked()
  await expect(admin.getByLabel(`Marketing for ${ISHA.name}`)).not.toBeChecked()
  await expect(admin.getByLabel(`Level for ${ISHA.name}`)).toHaveValue('member')
  // One link: the one on the page is the one in the invitation email (held, as no email service is set up).
  const invites = await rows<{ status: string; subject: string; text: string }>("SELECT status, subject, text FROM outbox WHERE to_email = ? AND kind = 'invite'", ISHA.email)
  expect(invites).toHaveLength(1)
  expect(invites[0]).toMatchObject({ status: 'held', subject: 'Your login to the Sthyra Digital desk' })
  expect(invites[0].text).toContain(link)
  const id = (await userRow(ISHA.email))!.id
  expect((await row<{ n: number }>('SELECT count(*) AS n FROM reset_tokens WHERE user_id = ? AND used_at IS NULL', id))!.n).toBe(1)
  // The token is not in the database as text (only its hash), and the link is not on the page after a reload.
  const token = link.split('/').pop()!
  expect(JSON.stringify(await row('SELECT * FROM users WHERE id = ?', id))).not.toContain(token)
  expect(JSON.stringify(await rows('SELECT * FROM reset_tokens WHERE user_id = ?', id))).not.toContain(token)
  await admin.reload({ waitUntil: 'networkidle' })
  expect(await admin.locator('main').innerText()).not.toContain(token)
  // The same email cannot be added twice, in any case.
  await admin.getByRole('button', { name: 'Add a person' }).click()
  await admin.getByLabel('Name', { exact: true }).fill('Isha Again')
  await admin.getByLabel('Email', { exact: true }).fill(ISHA.email.toUpperCase())
  await admin.getByRole('button', { name: 'Add person' }).click()
  await expect(alertIn(admin)).toContainText('That email is already in use.')
  expect((await row<{ n: number }>('SELECT count(*) AS n FROM users WHERE name = ?', 'Isha Again'))!.n).toBe(0)

  // Isha opens the link in her own browser, chooses a password and signs in with it. Opening it is not using it.
  const look = await stranger()
  await look.goto(link, { waitUntil: 'networkidle' })
  await expect(look.getByRole('heading', { name: 'Welcome, Isha' })).toBeVisible()
  await expect(look.getByRole('button', { name: 'Save my password' })).toBeVisible()
  ISHA.password = goodPassword()
  const isha = await followSetPasswordLink(browser, issues, link, ISHA.password)
  await signIn(isha, ISHA)
  expect(new URL(isha.url()).pathname).toBe('/dashboard')
  // The link has been used: opening it again shows no form.
  await isha.goto(link, { waitUntil: 'networkidle' })
  await expect(isha.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
  await expect(isha.locator('#new-pass')).toHaveCount(0)
  await isha.context().close()
})

test('changing the Level ends their session; the new Level applies at the next sign-in; Departments change', async ({ as }) => {
  expect(ISHA.password, 'the first test added Isha').not.toBe('')
  const isha = await as(ISHA)
  const id = (await userRow(ISHA.email))!.id
  expect(await sessions(id)).toBeGreaterThan(0)
  const admin = await as(person('admin'))
  await admin.goto('/settings', { waitUntil: 'networkidle' })
  await admin.getByLabel(`Level for ${ISHA.name}`).selectOption('manager')
  await until(async () => (await userRow(ISHA.email))!.level, (l) => l === 'manager', 'the new Level to save')
  expect(await sessions(id)).toBe(0)
  await isha.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  expect(new URL(isha.url()).pathname).toBe('/sign-in')
  await signIn(isha, ISHA)
  expect(new URL(isha.url()).pathname).toBe('/dashboard')
  await isha.goto('/account', { waitUntil: 'networkidle' })
  await expect(isha.locator('main')).toContainText('Manager')
  // A Manager still has no settings.
  await isha.goto('/settings', { waitUntil: 'domcontentloaded' })
  expect(new URL(isha.url()).pathname).toBe('/dashboard')

  // Departments are a label only: changing them ends nothing.
  await admin.goto('/settings', { waitUntil: 'networkidle' })
  // (The boxes show what is saved: each one changes once the server has answered, so they are clicked, not checked.)
  await admin.getByLabel(`Development for ${ISHA.name}`).click()
  await until(() => departmentsOf(ISHA.email), (d) => d.join() === 'creative', 'the Departments to save')
  await expect(admin.getByLabel(`Development for ${ISHA.name}`)).not.toBeChecked()
  await admin.getByLabel(`Marketing for ${ISHA.name}`).click()
  await until(() => departmentsOf(ISHA.email), (d) => d.join() === 'creative,marketing', 'the Departments to save')
  await expect(admin.getByLabel(`Marketing for ${ISHA.name}`)).toBeChecked()
  expect(await sessions(id)).toBeGreaterThan(0)
  expect((await row<{ n: number }>("SELECT count(*) AS n FROM activity WHERE what = 'Changed a Level' AND detail = ?", `${ISHA.name}: Member to Manager`))!.n).toBe(1)
})

test('switching a person off ends their session and keeps them out; switching them on lets them back', async ({ as, stranger }) => {
  const isha = await as(ISHA)
  const id = (await userRow(ISHA.email))!.id
  const admin = await as(person('admin'))
  await admin.goto('/settings', { waitUntil: 'networkidle' })
  const line = admin.getByRole('row').filter({ hasText: ISHA.name })
  await expect(line.getByRole('button', { name: 'On', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await line.getByRole('button', { name: 'On', exact: true }).click()
  await until(async () => (await userRow(ISHA.email))!.active, (a) => a === 0, 'the switch to save')
  await expect(line.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'false')
  expect(await sessions(id)).toBe(0)
  await isha.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  expect(new URL(isha.url()).pathname).toBe('/sign-in')
  // The right password no longer opens the door.
  const door = await stranger()
  await refusedSignIn(door, ISHA.email, ISHA.password)
  expect(await sessions(id)).toBe(0)
  // A person switched off gets no new set-password link either.
  await line.getByRole('button', { name: 'Send a new set-password link' }).click()
  await expect(alertIn(admin)).toContainText('Switch their access on first.')

  await line.getByRole('button', { name: 'Off', exact: true }).click()
  await until(async () => (await userRow(ISHA.email))!.active, (a) => a === 1, 'the switch to save')
  await expect(line.getByRole('button', { name: 'On', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await signIn(door, ISHA)
  expect(new URL(door.url()).pathname).toBe('/dashboard')
})

test('the last Admin cannot be demoted or switched off, and only an Admin can change anyone', async ({ as }) => {
  const admin = await as(person('admin'))
  const me = await userId('Ishaan Rao')
  expect((await row<{ n: number }>("SELECT count(*) AS n FROM users WHERE level = 'admin' AND active = 1"))!.n).toBe(1)
  await admin.goto('/settings', { waitUntil: 'networkidle' })
  await admin.getByLabel('Level for Ishaan Rao').selectOption('manager')
  await expect(alertIn(admin)).toContainText('You cannot demote yourself.')
  await admin.getByRole('row').filter({ hasText: 'Ishaan Rao' }).getByRole('button', { name: 'On', exact: true }).click()
  await expect(alertIn(admin)).toContainText('You cannot switch yourself off.')
  // Straight to the actions, too.
  expect((await callAction(admin, '/settings', 'app/settings/actions.ts', 'changeLevel', [me, 'member'])).text).toContain('You cannot demote yourself.')
  expect((await callAction(admin, '/settings', 'app/settings/actions.ts', 'setAccess', [me, false])).text).toContain('You cannot switch yourself off.')
  expect(await row('SELECT level, active FROM users WHERE id = ?', me)).toEqual({ level: 'admin', active: 1 })
  // A Manager and a Member cannot reach these actions at all.
  const isha = await userId(ISHA.name)
  for (const who of [person('manager', 'Meera'), person('member', 'Zoya')]) {
    const page = await as(who)
    await page.goto('/dashboard', { waitUntil: 'networkidle' })
    expect((await callAction(page, '/dashboard', 'app/settings/actions.ts', 'changeLevel', [me, 'member'])).text, who.name).toContain('You cannot do that.')
    expect((await callAction(page, '/dashboard', 'app/settings/actions.ts', 'setAccess', [isha, false])).text, who.name).toContain('You cannot do that.')
    expect((await callAction(page, '/dashboard', 'app/settings/actions.ts', 'setStudioTheme', ['mono'])).text, who.name).toContain('You cannot do that.')
  }
  expect(await row('SELECT level, active FROM users WHERE id = ?', me)).toEqual({ level: 'admin', active: 1 })
  expect(await row('SELECT level, active FROM users WHERE id = ?', isha)).toEqual({ level: 'manager', active: 1 })
  expect(await studio()).toBe('lavender')
})

test("a person's Level drop-down wears the design, like the desk's other fields", async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/settings', { waitUntil: 'networkidle' })
  const drawn = await admin.getByLabel('Level for Ishaan Rao').evaluate((el) => {
    // What the design's field colours come to on this page (a probe painted with the same theme variables), and a
    // drop-down the stylesheet does not reach, to show that the browser's own control would not pass.
    const probe = document.createElement('i')
    probe.style.cssText = 'background: var(--well); border: 1px solid var(--edge); color: var(--ink)'
    const plain = document.createElement('select')
    document.body.append(probe, plain)
    const [got, want] = [getComputedStyle(el), getComputedStyle(probe)]
    const seen = {
      fill: got.backgroundColor, wantFill: want.backgroundColor,
      edge: got.borderTopColor, wantEdge: want.borderTopColor,
      ink: got.color, wantInk: want.color,
      plainFill: getComputedStyle(plain).backgroundColor,
    }
    probe.remove()
    plain.remove()
    return seen
  })
  expect(drawn.fill, "the drop-down's fill is the design's field fill").toBe(drawn.wantFill)
  expect(drawn.edge, "its edge is the design's").toBe(drawn.wantEdge)
  expect(drawn.ink, "its words are in the design's ink").toBe(drawn.wantInk)
  expect(drawn.plainFill, "the browser's own drop-down is not drawn so").not.toBe(drawn.wantFill)
})

test("a person's own design changes only their own screens", async ({ as }) => {
  const isha = await as(ISHA)
  await isha.goto('/design', { waitUntil: 'networkidle' })
  await isha.getByRole('button', { name: /^Glass/ }).click()
  await until(async () => (await userRow(ISHA.email))!.theme, (t) => t === 'glass', 'the design to save')
  await expect(isha.getByRole('button', { name: /^Glass/ })).toHaveAttribute('aria-pressed', 'true')
  expect(await themeOf(isha, '/dashboard')).toBe('glass')
  expect(await themeOf(isha, '/design')).toBe('glass')
  const zoya = await as(person('member', 'Zoya'))
  expect(await themeOf(zoya, '/dashboard')).toBe('lavender')
  const admin = await as(person('admin'))
  expect(await themeOf(admin, '/dashboard')).toBe('lavender')
})

test("a design picked in Settings changes the Admin's own screens at once and the sign-in page, and no one else's", async ({ as, stranger }) => {
  const admin = await as(person('admin'))
  const isha = await as(ISHA)
  const zoya = await as(person('member', 'Zoya'))
  const door = await stranger()
  try {
    // The Admin has picked a design of their own before (on the Design page): Settings must still win for them.
    await admin.goto('/design', { waitUntil: 'networkidle' })
    await admin.getByRole('button', { name: /^Mono/ }).click()
    await expect(frame(admin)).toHaveAttribute('data-theme', 'mono')

    await admin.goto('/settings', { waitUntil: 'networkidle' })
    await admin.getByRole('button', { name: /^Graphite/ }).click()
    await until(studio, (s) => s === 'graphite', 'the studio design to save')
    // The screen they are on changes without a reload, and so does every other screen of theirs.
    await expect(frame(admin)).toHaveAttribute('data-theme', 'graphite')
    await expect(admin.getByRole('button', { name: /^Graphite/ })).toHaveAttribute('aria-pressed', 'true')
    expect(await themeOf(admin, '/dashboard')).toBe('graphite')
    expect((await userRow(person('admin').email))!.theme).toBe('graphite')
    expect(await themeOf(door, '/sign-in')).toBe('graphite')
    // Each person picks their own, so Isha and Zoya keep theirs.
    expect(await themeOf(isha, '/dashboard')).toBe('glass')
    expect(await themeOf(zoya, '/dashboard')).toBe('lavender')
  } finally {
    await demoDesign(admin)
  }
  await expect(frame(admin)).toHaveAttribute('data-theme', 'lavender')
  expect(await themeOf(door, '/sign-in')).toBe('lavender')
})

test('"one design for everyone" overrides each person\'s own, and turning it off gives it back', async ({ as, stranger }) => {
  const admin = await as(person('admin'))
  const isha = await as(ISHA)
  const zoya = await as(person('member', 'Zoya'))
  const door = await stranger()
  try {
    await admin.goto('/settings', { waitUntil: 'networkidle' })
    const who = admin.getByRole('group', { name: 'Who chooses the design' })
    await who.getByRole('button', { name: 'One design for everyone' }).click()
    await until(mode, (m) => m === 'one', 'the design mode to save')
    await expect(who.getByRole('button', { name: 'One design for everyone' })).toHaveAttribute('aria-pressed', 'true')
    await admin.getByRole('button', { name: /^Paper/ }).click()
    await until(studio, (s) => s === 'paper', 'the studio design to save')

    expect(await themeOf(isha, '/dashboard')).toBe('paper')
    expect(await themeOf(zoya, '/dashboard')).toBe('paper')
    expect(await themeOf(admin, '/dashboard')).toBe('paper')
    expect(await themeOf(door, '/sign-in')).toBe('paper')
    // Isha cannot pick her own while it is on, on the screen or through the action.
    await isha.goto('/design', { waitUntil: 'networkidle' })
    await expect(isha.getByText('The studio has chosen one design for everyone')).toBeVisible()
    await expect(isha.getByRole('button', { name: /^Forest/ })).toBeDisabled()
    // (A hosted desk's action ids are not known here, so there only the screen is checked.)
    if (!HOSTED) expect((await callAction(isha, '/design', 'app/design/actions.ts', 'chooseMyDesign', ['forest'])).text).toContain('The studio has chosen one design for everyone.')
    expect((await userRow(ISHA.email))!.theme).toBe('glass')
  } finally {
    await demoDesign(admin)
  }
  expect(await themeOf(isha, '/dashboard')).toBe('glass')
  expect(await themeOf(zoya, '/dashboard')).toBe('lavender')
  expect(await themeOf(admin, '/dashboard')).toBe('lavender')
})

/** Whether a room colour (a plain hex value) is dark. */
function darkRoom(hex: string): boolean {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? [...h].map((ch) => ch + ch).join('') : h
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16))
  return r * 299 + g * 587 + b * 114 < 127_500
}

test('every design in the picker can be chosen, and each one really restyles the page', async ({ as }) => {
  // Isha, added by this spec; whatever she wore before is put back at the end.
  const isha = await as(ISHA)
  await isha.goto('/design', { waitUntil: 'networkidle' })
  const before = (await frame(isha).getAttribute('data-theme')) ?? 'lavender'
  const cards = isha.locator('main button[aria-pressed]')
  const n = await cards.count()
  expect(n, 'designs on offer').toBe(22)
  const ids = new Set<string>()
  const looks = new Set<string>()
  try {
    for (let i = 0; i < n; i++) {
      await cards.nth(i).click()
      await expect(cards.nth(i)).toHaveAttribute('aria-pressed', 'true')
      const seen = await frame(isha).evaluate((el) => {
        const css = getComputedStyle(el)
        const v = (name: string) => css.getPropertyValue(name).trim()
        return {
          id: el.getAttribute('data-theme') ?? '', room: v('--room'), ink: v('--ink'), accent: v('--accent'),
          scheme: getComputedStyle(document.documentElement).colorScheme,
        }
      })
      expect(seen.id, `design ${i + 1} has an id`).not.toBe('')
      expect(seen.room && seen.ink && seen.accent, `design ${seen.id} sets its colours`).toBeTruthy()
      // The browser is told whether the page is dark or light, so the parts it draws itself (the calendar button of a
      // date field, an empty tick box, a drop-down list) show on it.
      expect(seen.scheme, `design ${seen.id} says whether it is a dark page or a light one`).toBe(darkRoom(seen.room) ? 'dark' : 'light')
      ids.add(seen.id)
      looks.add(`${seen.room}|${seen.ink}|${seen.accent}`)
    }
    expect(ids.size, 'every card is a different design').toBe(n)
    expect(looks.size, 'no two designs share the same room, ink and accent').toBe(n)
    // It is kept: another page of hers wears the last one picked.
    expect(await themeOf(isha, '/dashboard')).toBe([...ids].at(-1))
  } finally {
    await isha.goto('/design', { waitUntil: 'networkidle' })
    for (let i = 0; i < n; i++) {
      if ((await frame(isha).getAttribute('data-theme')) === before) break
      await cards.nth(i).click()
      await expect(cards.nth(i)).toHaveAttribute('aria-pressed', 'true')
    }
    await expect(frame(isha)).toHaveAttribute('data-theme', before)
  }
})
