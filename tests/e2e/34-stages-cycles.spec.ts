// Stages, Cycles and what a Template says, on a Project of this spec's own. Meera Pillai (Manager) adds the Client
// "Juniper Works" and its Enquiry (Branding and Social Media), moves the Enquiry on to Proposal sent and back to
// Discovery with the panel's Stage select, and marks it Won with Social Media a Retainer. On the Project: "Move to next
// stage" names the Stage it offered, so a second press from a page that is out of date moves nothing; "Make current" in
// the Stages dialog takes Branding back to Onboarding and the page says so; the current Stage's "what happens" line is
// under the strip and every Stage's is in the dialog; a Deliverable's notes are with it, and whole in its history; "Add
// link" names one Deliverable with "For"; a repeating Milestone added to the Retainer is in the next Cycle after "Create
// it now". Steps run in order; rows are looked up by this spec's Client and the Project code read from the address.
// Changes shared demo data: adds the Client "Juniper Works" (Active from the Won), its Enquiry "Juniper Works identity"
// (Won), and the Project made from it (Active, Branding at Onboarding, the Social Media Retainer with this month's
// Cycle and next month's), with their activity rows, the link "Juniper moodboard" (live) and the Milestone "Monthly
// review" in both Cycles. Nothing seeded is changed.
import type { Page } from '@playwright/test'
import { expect, person, row, rows, test, until } from './fixtures'

test.describe.configure({ mode: 'serial' })

const CLIENT = 'Juniper Works'
const ENQUIRY = 'Juniper Works identity'
const LINK = 'Juniper moodboard'
const MILESTONE = 'Monthly review'

const main = (page: Page) => page.locator('main')
const panel = (page: Page) => main(page).getByRole('region', { name: ENQUIRY, exact: true })
const section = (page: Page, category: string) => main(page).locator(`#ws-${category}`)
const current = (page: Page, label: string) => main(page).getByRole('list', { name: label }).locator('[aria-current="step"]')

let clientId = ''
let enquiryId = ''
let code = ''
const enquiryStage = async () => (await row<{ stage: string }>('SELECT stage FROM enquiries WHERE id = ?', enquiryId))?.stage
const branding = () =>
  row<{ id: string; stage: string | null }>(
    `SELECT w.id, s.name AS stage FROM workstreams w JOIN projects p ON p.id = w.project_id LEFT JOIN workstream_stages s ON s.id = w.stage_id
      WHERE p.code = ? AND w.category = 'branding'`,
    code,
  )
const stageMoves = async (workstreamId: string) =>
  rows<{ old_value: string; new_value: string }>("SELECT old_value, new_value FROM activity WHERE subject_id = ? AND kind = 'stage' ORDER BY at, id", workstreamId)

test('Meera moves an Enquiry back from Proposal sent to Discovery with the Stage select, then marks it Won', async ({ as }) => {
  test.setTimeout(90_000)
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/clients', { waitUntil: 'networkidle' })
  await main(meera).getByRole('button', { name: 'New client', exact: true }).click()
  const newClient = meera.getByRole('dialog', { name: 'New client' })
  await newClient.getByLabel('Name', { exact: true }).fill(CLIENT)
  await newClient.getByRole('button', { name: 'Add client', exact: true }).click()
  await meera.waitForURL((u) => /^\/clients\/[^/]+$/.test(u.pathname))
  await meera.waitForLoadState('networkidle')
  clientId = (await row<{ id: string }>('SELECT id FROM clients WHERE name = ?', CLIENT))!.id

  await main(meera).getByRole('link', { name: 'New enquiry', exact: true }).click()
  await meera.waitForURL((u) => u.pathname === '/enquiries' && u.searchParams.get('new') === clientId)
  const add = meera.getByRole('dialog', { name: 'New enquiry' })
  await expect(add).toBeVisible()
  await add.getByLabel('Title', { exact: true }).fill(ENQUIRY)
  await add.getByRole('group', { name: 'Categories' }).getByLabel('Branding', { exact: true }).check()
  await add.getByRole('group', { name: 'Categories' }).getByLabel('Social Media', { exact: true }).check()
  await add.getByRole('button', { name: 'Add enquiry', exact: true }).click()
  await expect(add).toBeHidden()
  enquiryId = (await until(() => row<{ id: string }>('SELECT id FROM enquiries WHERE client_id = ? AND title = ?', clientId, ENQUIRY), (e) => !!e, 'the new Enquiry'))!.id

  await meera.goto(`/enquiries?e=${enquiryId}`, { waitUntil: 'networkidle' })
  await panel(meera).getByRole('button', { name: 'Move to Discovery' }).click()
  await until(enquiryStage, (s) => s === 'discovery', 'the Enquiry in Discovery')
  await panel(meera).getByRole('button', { name: 'Move to Proposal sent' }).click()
  await until(enquiryStage, (s) => s === 'proposal_sent', 'the Enquiry in Proposal sent')
  await expect(panel(meera).getByRole('button', { name: /^Move to / })).toHaveCount(0)

  // Back to Discovery: the select offers the three open Stages, and Won and Lost keep their own controls.
  const select = panel(meera).getByRole('combobox', { name: 'Stage', exact: true })
  await expect(select).toHaveValue('proposal_sent')
  expect(await select.locator('option').allTextContents()).toEqual(['New', 'Discovery', 'Proposal sent'])
  await select.selectOption({ label: 'Discovery' })
  await panel(meera).getByRole('button', { name: 'Change stage', exact: true }).click()
  await until(enquiryStage, (s) => s === 'discovery', 'the Enquiry back in Discovery')
  await expect(panel(meera).getByRole('button', { name: 'Move to Proposal sent' })).toBeVisible()
  await expect(panel(meera).getByRole('combobox', { name: 'Stage', exact: true })).toHaveValue('discovery')
  expect(await rows("SELECT old_value, new_value FROM activity WHERE subject_id = ? AND kind = 'stage' ORDER BY at, id", enquiryId)).toEqual([
    { old_value: 'New', new_value: 'Discovery' },
    { old_value: 'Discovery', new_value: 'Proposal sent' },
    { old_value: 'Proposal sent', new_value: 'Discovery' },
  ])

  await panel(meera).getByRole('button', { name: 'Mark as Won' }).click()
  const won = meera.getByRole('dialog', { name: 'Mark as Won' })
  await expect(won).toBeVisible()
  await won.getByRole('group', { name: 'Branding', exact: true }).getByLabel('Fixed-scope', { exact: true }).check()
  await won.getByRole('group', { name: 'Social Media', exact: true }).getByLabel('Retainer', { exact: true }).check()
  await Promise.all([
    meera.waitForURL((u) => /^\/projects\/SD-\d{2}-\d{3}$/.test(u.pathname), { timeout: 15_000 }),
    won.getByRole('button', { name: 'Create the project' }).click(),
  ])
  await meera.waitForLoadState('networkidle')
  code = new URL(meera.url()).pathname.split('/').pop()!
  // Won makes no Stage select: the panel shows the Project it became.
  await meera.goto(`/enquiries?e=${enquiryId}`, { waitUntil: 'networkidle' })
  await expect(panel(meera).getByRole('combobox', { name: 'Stage', exact: true })).toHaveCount(0)
})

test('"Move to next stage" names its Stage: a press from a page that is out of date moves nothing; "Make current" goes back', async ({ as }) => {
  test.setTimeout(90_000)
  const meera = await as(person('manager', 'Meera'))
  const stale = await as(person('manager', 'Meera'))
  for (const page of [meera, stale]) await page.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  const ws = (await branding())!
  expect(ws.stage).toBe('Onboarding')
  await expect(current(meera, 'Branding stages')).toContainText('Onboarding')

  await section(meera, 'branding').getByRole('button', { name: 'Move to next stage' }).click()
  await expect(current(meera, 'Branding stages')).toContainText('Discovery')
  await until(branding, (b) => b?.stage === 'Discovery', 'Branding at Discovery')
  // The other page still offers Discovery: pressing it there changes nothing and writes no second row.
  await section(stale, 'branding').getByRole('button', { name: 'Move to next stage' }).click()
  await expect(current(stale, 'Branding stages')).toContainText('Discovery')
  await stale.reload({ waitUntil: 'networkidle' })
  await expect(current(stale, 'Branding stages')).toContainText('Discovery')
  expect((await branding())!.stage).toBe('Discovery')
  expect(await stageMoves(ws.id)).toEqual([{ old_value: 'Onboarding', new_value: 'Discovery' }])

  // The dialog lists what happens in each Stage; "Make current" takes Branding back to Onboarding.
  await section(meera, 'branding').getByRole('button', { name: 'Edit stages', exact: true }).click()
  const dialog = meera.getByRole('dialog', { name: 'Stages of Branding' })
  await expect(dialog).toContainText('Draw logo routes with colour and type, shown on a few real uses · Finished when: One route chosen')
  await expect(dialog).toContainText('Finished when: Finals handed over')
  await expect(dialog.getByRole('button', { name: 'Make Discovery current' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Make Onboarding current', exact: true }).click()
  await until(branding, (b) => b?.stage === 'Onboarding', 'Branding back at Onboarding')
  await expect(dialog.getByRole('button', { name: 'Make Discovery current', exact: true })).toBeVisible()
  await meera.keyboard.press('Escape')
  await meera.reload({ waitUntil: 'networkidle' })
  await expect(current(meera, 'Branding stages')).toContainText('Onboarding')
  await expect(main(meera).getByRole('region', { name: 'Recent activity' })).toContainText('Discovery → Onboarding')
  expect(await stageMoves(ws.id)).toEqual([
    { old_value: 'Onboarding', new_value: 'Discovery' },
    { old_value: 'Discovery', new_value: 'Onboarding' },
  ])
  // Under the strip, quietly: what happens in the current Stage and when it is finished.
  await expect(section(meera, 'branding')).toContainText('Kick-off call, collect the brief, any strategy work and existing brand files · Finished when: Brief agreed')
})

test('a Deliverable\'s notes are with it and whole in its history; "Add link" can name it', async ({ as }) => {
  test.setTimeout(90_000)
  const meera = await as(person('manager', 'Meera'))
  await meera.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  const brand = section(meera, 'branding')
  const moodboards = brand.getByRole('row').filter({ has: meera.getByRole('link', { name: 'Moodboards', exact: true }) })
  await expect(moodboards).toContainText('A direction check; further changes go into the logo routes')

  await moodboards.getByRole('link', { name: 'Moodboards', exact: true }).click()
  await meera.waitForURL((u) => !!u.searchParams.get('d'))
  await meera.waitForLoadState('networkidle')
  await expect(brand.getByRole('region', { name: 'History of Moodboards' }).getByLabel('Notes on Moodboards')).toHaveText('A direction check; further changes go into the logo routes')

  const files = main(meera).getByRole('region', { name: 'Working files' })
  await files.getByRole('button', { name: 'Add link' }).click()
  const add = meera.getByRole('dialog', { name: 'Add a working-file link' })
  await expect(add.getByLabel('For', { exact: true })).toHaveCount(0)
  await add.getByLabel('Label', { exact: true }).fill(LINK)
  await add.getByLabel('Workstream', { exact: true }).selectOption({ label: 'Branding' })
  const forWhat = add.getByLabel('For', { exact: true })
  expect((await forWhat.locator('option').allTextContents())[0]).toBe('The whole workstream')
  await forWhat.selectOption({ label: 'Moodboards' })
  await add.getByLabel('Address', { exact: true }).fill('https://www.figma.com/file/juniper-moodboard')
  await add.getByRole('button', { name: 'Add link' }).click()
  await expect(add).toBeHidden()
  const link = await until(
    () =>
      row<{ deliverable: string | null; workstream: string | null }>(
        `SELECT d.name AS deliverable, w.category AS workstream FROM links l JOIN projects p ON p.id = l.project_id
           LEFT JOIN deliverables d ON d.id = l.deliverable_id LEFT JOIN workstreams w ON w.id = l.workstream_id
          WHERE p.code = ? AND l.label = ?`,
        code,
        LINK,
      ),
    (l) => !!l,
    'the link',
  )
  expect(link).toEqual({ deliverable: 'Moodboards', workstream: 'branding' })
  await expect(files).toContainText('Figma · Branding · Moodboards')
  await expect(moodboards.getByRole('link', { name: `Figma · ${LINK}` })).toBeVisible()
})

test('a repeating Milestone added to the Retainer is in the next Cycle after "Create it now"', async ({ as }) => {
  test.setTimeout(90_000)
  const meera = await as(person('manager', 'Meera'))
  await meera.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  // A Fixed-scope Workstream's Milestone does not repeat: no tick there.
  await section(meera, 'branding').getByRole('button', { name: 'Add milestone' }).click()
  const fixed = meera.getByRole('dialog', { name: 'Add a milestone to Branding' })
  await expect(fixed.getByLabel('Milestone', { exact: true })).toBeVisible()
  await expect(fixed.getByLabel('Repeats every cycle')).toHaveCount(0)
  await meera.keyboard.press('Escape')

  const social = section(meera, 'social_media')
  await social.getByRole('button', { name: 'Add milestone' }).click()
  const dialog = meera.getByRole('dialog', { name: 'Add a milestone to Social Media' })
  await dialog.getByLabel('Milestone', { exact: true }).fill(MILESTONE)
  await dialog.getByLabel('Repeats every cycle').check()
  await dialog.getByRole('button', { name: 'Add milestone' }).click()
  await expect(dialog).toBeHidden()
  await expect(social).toContainText(MILESTONE)
  const ofMonth = () =>
    rows<{ month: string; recurring: number }>(
      `SELECT c.month, m.recurring FROM milestones m JOIN cycles c ON c.id = m.cycle_id JOIN workstreams w ON w.id = m.workstream_id
         JOIN projects p ON p.id = w.project_id WHERE p.code = ? AND m.name = ? ORDER BY c.month`,
      code,
      MILESTONE,
    )
  expect(await until(ofMonth, (r) => r.length === 1, 'the Milestone in the first Cycle')).toEqual([{ month: expect.stringMatching(/^\d{4}-\d{2}$/), recurring: 1 }])

  await social.getByRole('button', { name: 'Create it now', exact: true }).click()
  const both = await until(ofMonth, (r) => r.length === 2, 'the Milestone in the next Cycle')
  expect(both.map((r) => r.recurring)).toEqual([1, 1])
  await meera.reload({ waitUntil: 'networkidle' })
  await social.getByRole('link', { name: /^[A-Z][a-z]+ cycle$/ }).click()
  await meera.waitForURL((u) => u.searchParams.get('cycle') === both[1].month)
  await meera.waitForLoadState('networkidle')
  await expect(section(meera, 'social_media').getByRole('heading', { level: 3, name: /^[A-Z][a-z]+ cycle$/ })).toBeVisible()
  await expect(section(meera, 'social_media')).toContainText(MILESTONE)
})
