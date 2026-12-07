// Archiving and restoring an Enquiry and a Project on screen: Meera Pillai (Manager) adds a Client and an Enquiry
// (Campaigns and Social Media), archives the Enquiry from its panel ("Show archived" lists it under the board; its
// panel keeps its notes and has no "Add a note") and restores it; marks it Won with Social Media a Retainer, where
// "Archive enquiry" is gone and the action itself answers 'Archive the project instead.'. On the Project she adds Farah
// Khan (Member) and a note, and Farah adds a working-file link; then Meera archives the Project from its page (asked
// first, "Keep it" changes nothing). Archived, the page is a read-only record for Meera and for Farah: no "Add person",
// "Add note", "Add link", "Archive", Deliverable state control or "Create it now"; the tasks line reads "Hidden until
// the project is restored" and the Retainer says next month's Cycle is not made. For both of them a task of the Project
// no longer opens from its address ('/tasks?t='), and "New task" no longer takes the Project ('/tasks?new=1&project='
// asks for a Project and does not offer this one). It leaves the Projects list, is listed by "Show archived", and is
// restored, where the task opens again; set to Paused the Retainer again says its next Cycle is not made, and back to
// Active the promise and "Create it now" return. Steps run in order; rows are looked up by this spec's Client and the
// Project code read from the address after Won. With DESK_LOOK_DIR set, it saves six full-page pictures there.
// Changes shared demo data: adds the Client "Marigold Stays" (Active from the Won), its Enquiry "Marigold Stays launch
// film" (Won), and the Project made from it (Active and live at the end, with a Campaigns Workstream and a Social Media
// Retainer with its first Cycle, both from their Templates), with their activity rows (the archive and restore, the
// status changes, Farah Khan added and removed, the note and the link added and archived). Farah's link and Meera's note
// are left archived, and Farah Khan is not left on the Project.
import type { Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { callAction, expect, person, row, rows, test, until } from './fixtures'

test.describe.configure({ mode: 'serial' })

const CLIENT = 'Marigold Stays'
const ENQUIRY = 'Marigold Stays launch film'
const LOOK = process.env.DESK_LOOK_DIR
const FARAH = 'Farah Khan'
const NOTE = 'Marigold Stays asked to hold the launch film until the season opens.'
const LINK = 'Marigold shot list'
/** The month as the screen names a Cycle (cycleName: 'January', no year); a pattern, as the specs run on the real day. */
const CYCLE_OFF = (why: string) => new RegExp(`While the project is ${why}, the [A-Z][a-z]+ cycle is not made\\.`)
const PROMISE = "cycle's tasks are created on"

const main = (page: Page) => page.locator('main')
/** A Stage column, by the start of its name ('New, 1 enquiry'), as spec 23 finds it. */
const lane = (page: Page, stage: string) => main(page).getByRole('region', { name: new RegExp(`^${stage}, \\d+ enquir`) })
/** The open Enquiry's panel, named by its title. */
const panel = (page: Page) => main(page).getByRole('region', { name: ENQUIRY, exact: true })
/** Regions of the Project page. */
const region = (page: Page, name: string) => main(page).getByRole('region', { name, exact: true })
const section = (page: Page, category: string) => main(page).locator(`#ws-${category}`)
const SECTIONS = ['campaigns', 'social_media']
/** Every Deliverable state control on the page. */
const stateControls = (page: Page) => main(page).getByRole('button', { name: /^Deliverable state of .*\. Change$/ })
/** The "Open enquiries" tile's number. */
const openCount = async (page: Page) => Number(await main(page).locator('.count').filter({ hasText: 'Open enquiries' }).locator('b').innerText())

/** A full-page picture at 1440 and at 390 px wide, when DESK_LOOK_DIR is set; the page is left at 1440. */
async function look(page: Page, name: string) {
  if (!LOOK) return
  mkdirSync(LOOK, { recursive: true })
  for (const [prefix, width] of [['', 1440], ['p-', 390]] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForLoadState('networkidle')
    if (width === 390) expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${name} sideways at 390 px`).toBeLessThanOrEqual(0)
    await page.screenshot({ path: join(LOOK, `${prefix}${name}.png`), fullPage: true })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

let clientId = ''
let enquiryId = ''
let code = ''
const enquiryRow = () => row<{ stage: string; archived_at: string | null }>('SELECT stage, archived_at FROM enquiries WHERE id = ?', enquiryId)
const projectRow = () => row<{ archived_at: string | null }>('SELECT archived_at FROM projects WHERE code = ?', code)
const statusRow = () => row<{ status: string }>('SELECT status FROM projects WHERE code = ?', code)
const farahOn = async () =>
  (await row<{ n: number }>(
    'SELECT count(*)::int AS n FROM project_members m JOIN projects p ON p.id = m.project_id JOIN users u ON u.id = m.user_id WHERE p.code = ? AND u.name = ?',
    code,
    FARAH,
  ))!.n
const noteRow = () =>
  row<{ archived_at: string | null }>('SELECT n.archived_at FROM client_notes n JOIN projects p ON p.id = n.project_id WHERE p.code = ? AND n.body = ?', code, NOTE)
const linkRow = () =>
  row<{ archived_at: string | null }>('SELECT l.archived_at FROM links l JOIN projects p ON p.id = l.project_id WHERE p.code = ? AND l.label = ?', code, LINK)
let controlsBefore = 0
let taskId = ''

/**
 * What Tasks shows `page`'s person of this Project: `panel`, a task of it opened from its address; in the "New task"
 * dialog opened on this Project, `form` (the task's fields), `asks` (the dialog asks for a Project instead) and
 * `offered` (this Project among the choices).
 */
async function tasksOf(page: Page) {
  await page.goto(`/tasks?t=${taskId}`, { waitUntil: 'networkidle' })
  const panel = await main(page).locator('#task-detail').count()
  await page.goto(`/tasks?new=1&project=${code}`, { waitUntil: 'networkidle' })
  const dialog = page.getByRole('dialog', { name: 'New task' })
  await expect(dialog).toBeVisible()
  return {
    panel,
    form: await dialog.getByLabel('Title', { exact: true }).count(),
    asks: await dialog.getByText('Choose the project first.', { exact: false }).count(),
    offered: await dialog.getByLabel('Project', { exact: true }).locator(`option[value="${code}"]`).count(),
  }
}
const SHOWN = { panel: 1, form: 1, asks: 0, offered: 1 }
const HIDDEN = { panel: 0, form: 0, asks: 1, offered: 0 }

test('Meera archives an Enquiry from its panel; "Show archived" lists it and "Restore enquiry" puts it back on the board', async ({ as }) => {
  test.setTimeout(90_000)
  const meera = await as(person('manager', 'Meera'))

  await meera.goto('/clients', { waitUntil: 'networkidle' })
  await main(meera).getByRole('button', { name: 'New client', exact: true }).click()
  const newClient = meera.getByRole('dialog', { name: 'New client' })
  await newClient.getByLabel('Name', { exact: true }).fill(CLIENT)
  await newClient.getByLabel('City', { exact: true }).fill('Goa')
  await newClient.getByRole('button', { name: 'Add client', exact: true }).click()
  await meera.waitForURL((u) => /^\/clients\/[^/]+$/.test(u.pathname))
  await meera.waitForLoadState('networkidle')
  clientId = (await row<{ id: string }>('SELECT id FROM clients WHERE name = ?', CLIENT))!.id

  await main(meera).getByRole('link', { name: 'New enquiry', exact: true }).click()
  await meera.waitForURL((u) => u.pathname === '/enquiries' && u.searchParams.get('new') === clientId)
  const add = meera.getByRole('dialog', { name: 'New enquiry' })
  await expect(add).toBeVisible()
  await add.getByLabel('Title', { exact: true }).fill(ENQUIRY)
  await add.getByRole('group', { name: 'Categories' }).getByLabel('Campaigns', { exact: true }).check()
  await add.getByRole('group', { name: 'Categories' }).getByLabel('Social Media', { exact: true }).check()
  await add.getByRole('button', { name: 'Add enquiry', exact: true }).click()
  await expect(add).toBeHidden()
  enquiryId = (await until(
    () => row<{ id: string }>('SELECT id FROM enquiries WHERE client_id = ? AND title = ?', clientId, ENQUIRY),
    (e) => !!e,
    'the new Enquiry',
  ))!.id

  // Live: on the board in New, counted, and its panel offers "Archive enquiry".
  await meera.goto(`/enquiries?e=${enquiryId}`, { waitUntil: 'networkidle' })
  await expect(lane(meera, 'New').getByRole('link', { name: ENQUIRY, exact: true })).toHaveCount(1)
  const before = await openCount(meera)
  await expect(panel(meera).getByLabel('Add a note', { exact: true })).toHaveCount(1)
  await panel(meera).getByRole('button', { name: 'Archive enquiry', exact: true }).click()
  await until(enquiryRow, (e) => !!e?.archived_at, 'the Enquiry archived')

  // Archived: the panel stays, says so, and offers only "Restore enquiry"; the board and the count leave it out.
  await expect(panel(meera)).toContainText('This enquiry is archived. It is hidden from the board until it is restored.')
  await expect(panel(meera).getByRole('button', { name: 'Restore enquiry', exact: true })).toBeVisible()
  await expect(panel(meera).getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await expect(panel(meera).getByRole('button', { name: /^Move to / })).toHaveCount(0)
  await expect(panel(meera).getByRole('button', { name: 'Mark as Won' })).toHaveCount(0)
  await expect(panel(meera).getByRole('heading', { name: 'Notes', exact: true })).toBeVisible()
  await expect(panel(meera).getByLabel('Add a note', { exact: true })).toHaveCount(0)
  await expect(panel(meera).getByRole('button', { name: 'Add note', exact: true })).toHaveCount(0)
  await expect(main(meera).getByRole('link', { name: ENQUIRY, exact: true })).toHaveCount(0)
  expect(await openCount(meera)).toBe(before - 1)

  await main(meera).getByRole('link', { name: 'Show archived', exact: true }).click()
  await meera.waitForURL((u) => u.searchParams.get('archived') === '1')
  await meera.waitForLoadState('networkidle')
  const archived = main(meera).getByRole('region', { name: 'Archived enquiries', exact: true })
  const archivedRow = archived.getByRole('row').filter({ has: meera.getByRole('link', { name: ENQUIRY, exact: true }) })
  await expect(archivedRow).toHaveCount(1)
  await expect(archivedRow).toContainText(CLIENT)
  await expect(archivedRow.getByRole('button', { name: 'Restore enquiry', exact: true })).toBeVisible()
  expect(await openCount(meera)).toBe(before - 1)
  await expect(main(meera).getByRole('link', { name: 'Hide archived', exact: true })).toBeVisible()
  await look(meera, 'enquiries-archived')

  // Its panel from the archived list: the archived line, no "Edit".
  await archivedRow.getByRole('link', { name: ENQUIRY, exact: true }).click()
  await meera.waitForURL((u) => u.searchParams.get('e') === enquiryId && u.searchParams.get('archived') === '1')
  await meera.waitForLoadState('networkidle')
  await expect(panel(meera)).toContainText('This enquiry is archived.')
  await expect(panel(meera).getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)

  await panel(meera).getByRole('button', { name: 'Restore enquiry', exact: true }).click()
  await until(enquiryRow, (e) => e?.archived_at === null, 'the Enquiry restored')
  expect((await enquiryRow())!.stage).toBe('new')
  await expect(panel(meera).getByRole('button', { name: 'Archive enquiry', exact: true })).toBeVisible()
  await expect(panel(meera).getByLabel('Add a note', { exact: true })).toHaveCount(1)
  await expect(archived).toContainText('No archived enquiries.')

  await meera.goto('/enquiries', { waitUntil: 'networkidle' })
  await expect(lane(meera, 'New').getByRole('link', { name: ENQUIRY, exact: true })).toHaveCount(1)
  expect(await openCount(meera)).toBe(before)
})

test('Meera marks it Won; the Won Enquiry cannot be archived, on screen or by calling the action', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto(`/enquiries?e=${enquiryId}`, { waitUntil: 'networkidle' })
  await panel(meera).getByRole('button', { name: 'Mark as Won' }).click()
  const won = meera.getByRole('dialog', { name: 'Mark as Won' })
  await expect(won).toBeVisible()
  await won.getByRole('group', { name: 'Campaigns', exact: true }).getByLabel('Fixed-scope', { exact: true }).check()
  await won.getByRole('group', { name: 'Social Media', exact: true }).getByLabel('Retainer', { exact: true }).check()
  await Promise.all([
    meera.waitForURL((u) => /^\/projects\/SD-\d{2}-\d{3}$/.test(u.pathname), { timeout: 15_000 }),
    won.getByRole('button', { name: 'Create the project' }).click(),
  ])
  await meera.waitForLoadState('networkidle')
  code = new URL(meera.url()).pathname.split('/').pop()!
  await expect(main(meera).getByRole('heading', { level: 1, name: ENQUIRY })).toBeVisible()
  expect(await enquiryRow()).toEqual({ stage: 'won', archived_at: null })
  expect(await rows('SELECT w.category, w.kind FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE p.code = ? ORDER BY w.category', code)).toEqual([
    { category: 'campaigns', kind: 'fixed' },
    { category: 'social_media', kind: 'retainer' },
  ])

  await meera.goto(`/enquiries?e=${enquiryId}`, { waitUntil: 'networkidle' })
  await expect(panel(meera).getByRole('link', { name: new RegExp(code) })).toBeVisible()
  await expect(panel(meera).getByRole('button', { name: 'Archive enquiry', exact: true })).toHaveCount(0)
  const r = await callAction(meera, '/enquiries', 'app/enquiries/actions.ts', 'archiveEnquiry', [enquiryId])
  expect(r.text).toContain('"ok":false')
  expect(r.text).toContain('Archive the project instead.')
  expect(await enquiryRow()).toEqual({ stage: 'won', archived_at: null })
})

test('before archiving: Meera adds Farah Khan and a note, Farah adds a link; the controls are there', async ({ as }) => {
  test.setTimeout(90_000)
  const meera = await as(person('manager', 'Meera'))
  const page = `/projects/${code}`
  await meera.goto(page, { waitUntil: 'networkidle' })

  const people = region(meera, 'People')
  await people.getByRole('button', { name: 'Add person', exact: true }).click()
  const addPerson = meera.getByRole('dialog', { name: 'Add a person to this project' })
  await addPerson.getByLabel('Person', { exact: true }).selectOption({ label: FARAH })
  await addPerson.getByRole('button', { name: 'Add to project' }).click()
  await expect(addPerson).toBeHidden()
  await until(farahOn, (n) => n === 1, 'Farah Khan on the Project')
  await expect(people).toContainText(FARAH)

  const notes = region(meera, 'Notes')
  await notes.getByRole('button', { name: 'Add note', exact: true }).click()
  const addNote = meera.getByRole('dialog', { name: 'Add a note' })
  await addNote.getByLabel('Note', { exact: true }).fill(NOTE)
  await addNote.getByRole('button', { name: 'Save note' }).click()
  await expect(addNote).toBeHidden()
  await until(noteRow, (n) => n?.archived_at === null, 'the note saved')
  await expect(notes).toContainText(NOTE)

  // The controls an archived page must not show, here while it is live.
  controlsBefore = await stateControls(meera).count()
  expect(controlsBefore).toBeGreaterThan(0)
  for (const c of SECTIONS) await expect(section(meera, c).getByRole('link', { name: /open task/i }).first()).toBeVisible()
  const social = section(meera, 'social_media')
  await expect(social).toContainText(PROMISE)
  await expect(social.getByRole('button', { name: 'Create it now', exact: true })).toBeVisible()

  // Live, a task of this Project opens from its address and "New task" takes the Project, for both of them.
  taskId = (await row<{ id: string }>(
    'SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = ? AND t.archived_at IS NULL ORDER BY t.title, t.id LIMIT 1',
    code,
  ))!.id
  expect(await tasksOf(meera)).toEqual(SHOWN)

  const farah = await as(person('member', 'Farah'))
  await farah.goto(page, { waitUntil: 'networkidle' })
  const files = region(farah, 'Working files')
  await files.getByRole('button', { name: 'Add link' }).click()
  const addLink = farah.getByRole('dialog', { name: 'Add a working-file link' })
  await addLink.getByLabel('Label', { exact: true }).fill(LINK)
  await addLink.getByLabel('Workstream', { exact: true }).selectOption({ label: 'Campaigns' })
  await addLink.getByLabel('Address', { exact: true }).fill('https://www.figma.com/file/marigold-shot-list')
  await addLink.getByRole('button', { name: 'Add link' }).click()
  await expect(addLink).toBeHidden()
  await expect(files.getByRole('link', { name: LINK })).toBeVisible()
  await expect(files.getByRole('button', { name: `Archive link ${LINK}` })).toBeVisible()
  await until(linkRow, (l) => l?.archived_at === null, 'the link saved')
  expect(await tasksOf(farah)).toEqual(SHOWN)
})

test('Meera archives the Project from its page (asked first); the page is a read-only record and the Projects list follows', async ({ as }) => {
  test.setTimeout(90_000)
  const meera = await as(person('manager', 'Meera'))
  const page = `/projects/${code}`
  const listed = async (path: string) => {
    await meera.goto(path, { waitUntil: 'networkidle' })
    return main(meera).locator(`a[href="${page}"]`).count()
  }
  expect(await listed('/projects')).toBe(1)

  await meera.goto(page, { waitUntil: 'networkidle' })
  const about = region(meera, 'About')
  // "Keep it" changes nothing.
  await about.getByRole('button', { name: 'Archive project', exact: true }).click()
  await expect(about).toContainText('It leaves the Projects list, the calendar and everyone')
  await about.getByRole('button', { name: 'Keep it', exact: true }).click()
  await expect(about.getByRole('button', { name: 'Archive project', exact: true })).toBeVisible()
  expect(await projectRow()).toEqual({ archived_at: null })

  await about.getByRole('button', { name: 'Archive project', exact: true }).click()
  await about.getByRole('button', { name: 'Yes, archive it', exact: true }).click()
  await until(projectRow, (p) => !!p?.archived_at, 'the Project archived')

  // Archived: the line and "Restore project", and nothing else that changes the Project.
  await expect(main(meera)).toContainText("This project is archived. It is hidden from the Projects list, the calendar and everyone's tasks until it is restored.")
  await expect(main(meera).getByRole('button', { name: 'Restore project', exact: true })).toHaveCount(1)
  await expect(main(meera).getByRole('button', { name: /^Edit/ })).toHaveCount(0)
  await expect(main(meera).getByRole('button', { name: 'Add workstream', exact: true })).toHaveCount(0)
  await expect(main(meera).getByLabel('Project status', { exact: true })).toHaveCount(0)
  await expect(main(meera).getByRole('button', { name: 'Archive project', exact: true })).toHaveCount(0)
  await expect(main(meera).getByRole('heading', { level: 1, name: ENQUIRY })).toBeVisible()

  // People: the Admin and Manager sentence, no "Add person", no "Remove".
  const people = region(meera, 'People')
  await expect(people.locator('p').last()).toHaveText('Members see this project because they are on it.')
  await expect(people).toContainText(FARAH)
  await expect(people.getByRole('button', { name: 'Add person', exact: true })).toHaveCount(0)
  await expect(people.getByRole('button', { name: /^Remove / })).toHaveCount(0)
  // Notes: read, not changed.
  const notes = region(meera, 'Notes')
  await expect(notes).toContainText(NOTE)
  await expect(notes.getByRole('button', { name: 'Add note', exact: true })).toHaveCount(0)
  await expect(notes.getByRole('button', { name: 'Archive', exact: true })).toHaveCount(0)
  // Working files: Farah's link listed, no "Add link", no "Archive".
  const files = region(meera, 'Working files')
  await expect(files.getByRole('link', { name: LINK })).toBeVisible()
  await expect(files.getByRole('button', { name: 'Add link' })).toHaveCount(0)
  await expect(files.getByRole('button', { name: /^Archive/ })).toHaveCount(0)
  // No Deliverable state control anywhere; the tasks line is plain text.
  await expect(stateControls(meera)).toHaveCount(0)
  for (const c of SECTIONS) {
    await expect(section(meera, c)).toContainText('Hidden until the project is restored')
    await expect(section(meera, c).getByRole('link', { name: /open tasks/i })).toHaveCount(0)
  }
  // The Retainer says its next Cycle is not made, and offers no "Create it now".
  const social = section(meera, 'social_media')
  await expect(social).toContainText(CYCLE_OFF('archived'))
  await expect(social).not.toContainText(PROMISE)
  await expect(social.getByRole('button', { name: 'Create it now', exact: true })).toHaveCount(0)
  // The note under the sections no longer says how to change a state.
  await expect(main(meera)).not.toContainText('select a state to change it')
  // Recent activity names the archiving.
  const activity = region(meera, 'Recent activity')
  await expect(activity).toContainText(/archived the project/i)
  await expect(activity).not.toContainText('Nothing has changed on this project yet.')
  await look(meera, 'project-archived-whole')

  expect(await listed('/projects')).toBe(0)
  expect(await listed('/projects?archived=1')).toBe(1)
  // Its tasks do not open, and "New task" does not take it.
  expect(await tasksOf(meera)).toEqual(HIDDEN)
})

test('Farah reads the archived Project: the archived line, no "Restore project", her link without "Archive"', async ({ as }) => {
  const farah = await as(person('member', 'Farah'))
  await farah.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  await expect(main(farah)).toContainText('This project is archived. It is hidden from the Projects list')
  await expect(main(farah).getByRole('button', { name: 'Restore project', exact: true })).toHaveCount(0)
  await expect(region(farah, 'People').locator('p').last()).toHaveText('You see this project because you are on it.')
  const files = region(farah, 'Working files')
  await expect(files.getByRole('link', { name: LINK })).toBeVisible()
  await expect(files.getByRole('button', { name: /^Archive/ })).toHaveCount(0)
  await expect(files.getByRole('button', { name: 'Add link' })).toHaveCount(0)
  await expect(stateControls(farah)).toHaveCount(0)
  for (const c of SECTIONS) await expect(section(farah, c)).toContainText('Hidden until the project is restored')
  await expect(section(farah, 'social_media')).toContainText(CYCLE_OFF('archived'))
  await expect(region(farah, 'Recent activity')).toContainText(/archived the project/i)
  await look(farah, 'project-archived-member')
  expect(await tasksOf(farah)).toEqual(HIDDEN)
})

test('Meera restores the Project: its controls are back; Paused, the Retainer makes no next Cycle; Active again, it does', async ({ as }) => {
  test.setTimeout(90_000)
  const meera = await as(person('manager', 'Meera'))
  const page = `/projects/${code}`
  await meera.goto(page, { waitUntil: 'networkidle' })
  await main(meera).getByRole('button', { name: 'Restore project', exact: true }).click()
  await until(projectRow, (p) => p?.archived_at === null, 'the Project restored')
  await expect(main(meera).getByLabel('Project status', { exact: true })).toBeVisible()
  await expect(main(meera).getByRole('button', { name: 'Edit project', exact: true })).toBeVisible()
  await expect(main(meera).getByRole('button', { name: 'Add workstream', exact: true })).toBeVisible()
  await expect(main(meera)).not.toContainText('This project is archived.')
  await expect(region(meera, 'People').getByRole('button', { name: 'Add person', exact: true })).toBeVisible()
  await expect(region(meera, 'Notes').getByRole('button', { name: 'Add note', exact: true })).toBeVisible()
  await expect(region(meera, 'Working files').getByRole('button', { name: 'Add link' })).toBeVisible()
  await expect(stateControls(meera)).toHaveCount(controlsBefore)
  await expect(main(meera)).toContainText('select a state to change it')
  for (const c of SECTIONS) {
    await expect(section(meera, c).getByRole('link', { name: /open task/i }).first()).toBeVisible()
    await expect(section(meera, c)).not.toContainText('Hidden until the project is restored')
  }
  const social = section(meera, 'social_media')
  await expect(social).toContainText(PROMISE)
  await expect(social.getByRole('button', { name: 'Create it now', exact: true })).toBeVisible()

  const listed = async (path: string) => {
    await meera.goto(path, { waitUntil: 'networkidle' })
    return main(meera).locator(`a[href="${page}"]`).count()
  }
  expect(await listed('/projects')).toBe(1)
  expect(await tasksOf(meera)).toEqual(SHOWN)

  // Paused: the Retainer says its next Cycle is not made, with no "Create it now".
  const setStatus = async (value: string, label: string) => {
    await meera.goto(page, { waitUntil: 'networkidle' })
    await main(meera).getByLabel('Project status', { exact: true }).selectOption(value)
    const why = meera.getByRole('dialog', { name: `Change the status to ${label}` })
    await why.getByRole('button', { name: 'Save status' }).click()
    await expect(why).toBeHidden()
    await until(statusRow, (p) => p?.status === value, `the Project ${label}`)
    await meera.reload({ waitUntil: 'networkidle' })
  }
  await setStatus('paused', 'Paused')
  await expect(section(meera, 'social_media')).toContainText(CYCLE_OFF('Paused'))
  await expect(section(meera, 'social_media')).not.toContainText(PROMISE)
  await expect(section(meera, 'social_media').getByRole('button', { name: 'Create it now', exact: true })).toHaveCount(0)

  await setStatus('active', 'Active')
  await expect(section(meera, 'social_media')).toContainText(PROMISE)
  await expect(section(meera, 'social_media')).not.toContainText(/cycle is not made/)
  await expect(section(meera, 'social_media').getByRole('button', { name: 'Create it now', exact: true })).toBeVisible()
})

test('tidy up: Farah archives her link, Meera archives her note and takes Farah off the Project', async ({ as }) => {
  const page = `/projects/${code}`
  const farah = await as(person('member', 'Farah'))
  await farah.goto(page, { waitUntil: 'networkidle' })
  const files = region(farah, 'Working files')
  await files.getByRole('button', { name: `Archive link ${LINK}` }).click()
  await until(linkRow, (l) => !!l?.archived_at, 'the link archived')
  await expect(files.getByRole('link', { name: LINK })).toHaveCount(0)

  const meera = await as(person('manager', 'Meera'))
  await meera.goto(page, { waitUntil: 'networkidle' })
  const notes = region(meera, 'Notes')
  await notes.getByRole('button', { name: 'Archive', exact: true }).click()
  await until(noteRow, (n) => !!n?.archived_at, 'the note archived')
  await expect(notes).not.toContainText(NOTE)

  await region(meera, 'People').getByRole('button', { name: `Remove ${FARAH}`, exact: true }).click()
  await until(farahOn, (n) => n === 0, 'Farah Khan off the Project')
  await expect(region(meera, 'People')).not.toContainText(FARAH)
  expect(await projectRow()).toEqual({ archived_at: null })
  expect(await statusRow()).toEqual({ status: 'active' })
})
