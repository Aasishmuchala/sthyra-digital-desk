// Archiving and restoring an Enquiry and a Project on screen: Meera Pillai (Manager) adds a Client and an Enquiry,
// archives the Enquiry from its panel ("Show archived" lists it under the board) and restores it; marks it Won, where
// "Archive enquiry" is gone and the action itself answers 'Archive the project instead.'; then archives the Project
// from its page (asked first, "Keep it" changes nothing), which leaves the Projects list and is listed by "Show
// archived", and restores it. Steps run in order; rows are looked up by this spec's Client and the Project code read
// from the address after Won. With DESK_LOOK_DIR set, it saves four full-page pictures there.
// Changes shared demo data: adds the Client "Marigold Stays" (Active from the Won), its Enquiry "Marigold Stays launch
// film" (Won), and the Project made from it (one Campaigns Workstream from its Template, live at the end), with their
// archive and restore activity rows.
import type { Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { callAction, expect, person, row, test, until } from './fixtures'

test.describe.configure({ mode: 'serial' })

const CLIENT = 'Marigold Stays'
const ENQUIRY = 'Marigold Stays launch film'
const LOOK = process.env.DESK_LOOK_DIR

const main = (page: Page) => page.locator('main')
/** A Stage column, by the start of its name ('New, 1 enquiry'), as spec 23 finds it. */
const lane = (page: Page, stage: string) => main(page).getByRole('region', { name: new RegExp(`^${stage}, \\d+ enquir`) })
/** The open Enquiry's panel, named by its title. */
const panel = (page: Page) => main(page).getByRole('region', { name: ENQUIRY, exact: true })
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
  await panel(meera).getByRole('button', { name: 'Archive enquiry', exact: true }).click()
  await until(enquiryRow, (e) => !!e?.archived_at, 'the Enquiry archived')

  // Archived: the panel stays, says so, and offers only "Restore enquiry"; the board and the count leave it out.
  await expect(panel(meera)).toContainText('This enquiry is archived. It is hidden from the board until it is restored.')
  await expect(panel(meera).getByRole('button', { name: 'Restore enquiry', exact: true })).toBeVisible()
  await expect(panel(meera).getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await expect(panel(meera).getByRole('button', { name: /^Move to / })).toHaveCount(0)
  await expect(panel(meera).getByRole('button', { name: 'Mark as Won' })).toHaveCount(0)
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
  await Promise.all([
    meera.waitForURL((u) => /^\/projects\/SD-\d{2}-\d{3}$/.test(u.pathname), { timeout: 15_000 }),
    won.getByRole('button', { name: 'Create the project' }).click(),
  ])
  await meera.waitForLoadState('networkidle')
  code = new URL(meera.url()).pathname.split('/').pop()!
  await expect(main(meera).getByRole('heading', { level: 1, name: ENQUIRY })).toBeVisible()
  expect(await enquiryRow()).toEqual({ stage: 'won', archived_at: null })

  await meera.goto(`/enquiries?e=${enquiryId}`, { waitUntil: 'networkidle' })
  await expect(panel(meera).getByRole('link', { name: new RegExp(code) })).toBeVisible()
  await expect(panel(meera).getByRole('button', { name: 'Archive enquiry', exact: true })).toHaveCount(0)
  const r = await callAction(meera, '/enquiries', 'app/enquiries/actions.ts', 'archiveEnquiry', [enquiryId])
  expect(r.text).toContain('"ok":false')
  expect(r.text).toContain('Archive the project instead.')
  expect(await enquiryRow()).toEqual({ stage: 'won', archived_at: null })
})

test('Meera archives the Project from its page (asked first) and restores it; the Projects list follows', async ({ as }) => {
  test.setTimeout(90_000)
  const meera = await as(person('manager', 'Meera'))
  const page = `/projects/${code}`
  const listed = async (path: string) => {
    await meera.goto(path, { waitUntil: 'networkidle' })
    return main(meera).locator(`a[href="${page}"]`).count()
  }
  expect(await listed('/projects')).toBe(1)

  await meera.goto(page, { waitUntil: 'networkidle' })
  const about = main(meera).getByRole('region', { name: 'About', exact: true })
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
  await look(meera, 'project-archived-whole')

  expect(await listed('/projects')).toBe(0)
  expect(await listed('/projects?archived=1')).toBe(1)

  await meera.goto(page, { waitUntil: 'networkidle' })
  await main(meera).getByRole('button', { name: 'Restore project', exact: true }).click()
  await until(projectRow, (p) => p?.archived_at === null, 'the Project restored')
  await expect(main(meera).getByLabel('Project status', { exact: true })).toBeVisible()
  await expect(main(meera).getByRole('button', { name: 'Edit project', exact: true })).toBeVisible()
  await expect(main(meera).getByRole('button', { name: 'Add workstream', exact: true })).toBeVisible()
  await expect(main(meera)).not.toContainText('This project is archived.')
  expect(await listed('/projects')).toBe(1)
})
