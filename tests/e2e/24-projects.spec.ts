// Projects: the list and a Project's page. Ishaan (Admin) sees every seeded Project with its value, the Paused tab and
// the Manager filter; on SD-26-013 he adds Dev Malhotra (who gets a notice), is refused taking Nikhil Verma off while
// Nikhil has open tasks there, and pauses the Project with a note (an activity row of kind `status`). Zoya (Member)
// sees only SD-26-011, no value anywhere, and a 404 for a Project she is not on.
// Changes shared demo data: SD-26-013 is left Paused with a note, and Dev Malhotra is left on it. Steps run in order.
import type { Page } from '@playwright/test'
import { expect, person, projectId, row, test, until, userId } from './fixtures'

test.describe.configure({ mode: 'serial' })

const SEEDED = ['SD-26-004', 'SD-26-006', 'SD-26-008', 'SD-26-009', 'SD-26-010', 'SD-26-011', 'SD-26-012', 'SD-26-013', 'SD-26-014', 'SD-26-015']
const NOTE = 'The client asked us to wait for their board to approve the investor pages.'

const main = (page: Page) => page.locator('main')
const peopleOf = (page: Page) => main(page).getByRole('region', { name: 'People', exact: true })
const member = async (code: string, name: string) =>
  (await row<{ n: number }>(
    'SELECT count(*) AS n FROM project_members m JOIN projects p ON p.id = m.project_id JOIN users u ON u.id = m.user_id WHERE p.code = ? AND u.name = ?',
    code,
    name,
  ))!.n

test('Ishaan sees every seeded project, the Paused tab and the Agreed values', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/projects', { waitUntil: 'networkidle' })
  // Spec 23 has added SD-26-016 by now: the seeded ten are named, not counted.
  for (const code of SEEDED) await expect(main(admin).getByText(code, { exact: true }), code).toBeVisible()
  await expect(main(admin).getByRole('row').filter({ hasText: 'SD-26-011' })).toContainText('₹14,00,000')
  await expect(main(admin).getByRole('link', { name: 'Go to Enquiries' })).toHaveAttribute('href', '/enquiries')
  await expect(main(admin).getByRole('link', { name: 'Show archived' })).toHaveAttribute('href', '/projects?archived=1')

  await main(admin).getByRole('navigation', { name: 'Project status' }).getByRole('link', { name: /^Paused/ }).click()
  await admin.waitForURL((u) => u.searchParams.get('status') === 'paused')
  await expect(main(admin).getByText('SD-26-010', { exact: true })).toBeVisible()
  await expect(main(admin).getByText('SD-26-011', { exact: true })).toHaveCount(0)
  await expect(main(admin).getByRole('heading', { name: 'Paused projects' })).toBeVisible()
})

test('Meera filters the list by Manager', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/projects', { waitUntil: 'networkidle' })
  // Picking a Manager sends the filter at once, as on the Clients list: there is no "Show" button.
  await expect(main(meera).getByRole('button', { name: 'Show', exact: true })).toHaveCount(0)
  await main(meera).getByLabel('Manager', { exact: true }).selectOption({ label: 'Meera Pillai' })
  const id = await userId('Meera Pillai')
  await meera.waitForURL((u) => u.searchParams.get('manager') === id)
  // SD-26-009 and SD-26-011 are Meera's; SD-26-013 is Kabir's.
  await expect(main(meera).getByText('SD-26-009', { exact: true })).toBeVisible()
  await expect(main(meera).getByText('SD-26-011', { exact: true })).toBeVisible()
  await expect(main(meera).getByText('SD-26-013', { exact: true })).toHaveCount(0)
})

test('Meera filters the list by Category and by Client', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/projects', { waitUntil: 'networkidle' })
  const listed = async (code: string, shown: boolean) =>
    expect(main(meera).getByText(code, { exact: true }), code).toHaveCount(shown ? 1 : 0)
  await main(meera).getByLabel('Category', { exact: true }).selectOption({ label: 'Website' })
  await meera.waitForURL((u) => u.searchParams.get('category') === 'website')
  for (const code of ['SD-26-009', 'SD-26-011', 'SD-26-013']) await listed(code, true)
  for (const code of ['SD-26-012', 'SD-26-015']) await listed(code, false)

  await main(meera).getByLabel('Client', { exact: true }).selectOption({ label: 'Aranya Living' })
  await meera.waitForURL((u) => u.searchParams.get('client') !== null)
  expect(new URL(meera.url()).searchParams.get('category')).toBe('website')
  await listed('SD-26-011', true)
  for (const code of ['SD-26-009', 'SD-26-012', 'SD-26-013', 'SD-26-015']) await listed(code, false)

  await main(meera).getByLabel('Category', { exact: true }).selectOption({ label: 'All categories' })
  // The form sends an empty `category=` for "All categories"; the page ignores it, and the Client stays.
  await meera.waitForURL((u) => !u.searchParams.get('category') && !!u.searchParams.get('client'))
  await listed('SD-26-011', true)
})

test('adding Dev Malhotra to SD-26-013 gives him a notice', async ({ as }) => {
  expect(await member('SD-26-013', 'Dev Malhotra'), 'Dev is not on SD-26-013 yet').toBe(0)
  const dev = await userId('Dev Malhotra')
  const notices = async () =>
    (await row<{ n: number }>("SELECT count(*) AS n FROM notices WHERE user_id = ? AND kind = 'project-added' AND href = '/projects/SD-26-013'", dev))!.n
  const before = await notices()

  const admin = await as(person('admin'))
  await admin.goto('/projects/SD-26-013', { waitUntil: 'networkidle' })
  await peopleOf(admin).getByRole('button', { name: 'Add person' }).click()
  const dialog = admin.getByRole('dialog', { name: 'Add a person to this project' })
  await dialog.getByLabel('Person', { exact: true }).selectOption({ label: 'Dev Malhotra' })
  await dialog.getByRole('button', { name: 'Add to project' }).click()
  await expect(dialog).toBeHidden()
  await expect(peopleOf(admin).getByRole('button', { name: 'Remove Dev Malhotra' })).toBeVisible()

  await until(() => member('SD-26-013', 'Dev Malhotra'), (n) => n === 1, 'Dev to be on SD-26-013')
  await until(notices, (n) => n === before + 1, "Dev's notice")
  const notice = await row<{ title: string; body: string }>(
    "SELECT title, body FROM notices WHERE user_id = ? AND kind = 'project-added' AND href = '/projects/SD-26-013' ORDER BY at DESC LIMIT 1",
    dev,
  )
  expect(notice).toEqual({ title: 'You are on Indus investor site', body: 'Ishaan Rao added you to SD-26-013.' })
})

test('removing Nikhil Verma from SD-26-013 is refused while he has open tasks there', async ({ as }) => {
  const open = await row<{ n: number }>(
    "SELECT count(*) AS n FROM tasks WHERE project_id = ? AND assignee_id = ? AND state <> 'done' AND archived_at IS NULL",
    await projectId('SD-26-013'),
    await userId('Nikhil Verma'),
  )
  expect(open!.n, 'Nikhil has open tasks on SD-26-013').toBeGreaterThan(0)

  const admin = await as(person('admin'))
  await admin.goto('/projects/SD-26-013', { waitUntil: 'networkidle' })
  await peopleOf(admin).getByRole('button', { name: 'Remove Nikhil Verma' }).click()
  // The words of removeMember in lib/projects.ts.
  await expect(peopleOf(admin).getByRole('alert')).toHaveText('They still have open tasks on this project.')
  expect(await member('SD-26-013', 'Nikhil Verma')).toBe(1)
})

test('pausing SD-26-013 with a note shows Paused and the note, and records the change', async ({ as }) => {
  const id = await projectId('SD-26-013')
  const changes = async () => (await row<{ n: number }>("SELECT count(*) AS n FROM activity WHERE project_id = ? AND kind = 'status' AND new_value = 'Paused'", id))!.n
  const before = await changes()

  const admin = await as(person('admin'))
  await admin.goto('/projects/SD-26-013', { waitUntil: 'networkidle' })
  await main(admin).getByLabel('Project status', { exact: true }).selectOption('paused')
  await main(admin).getByLabel('Status note', { exact: true }).fill(NOTE)
  await main(admin).getByRole('button', { name: 'Save status' }).click()

  const about = main(admin).getByRole('region', { name: 'About', exact: true })
  await expect(about.getByText('Paused', { exact: true })).toBeVisible()
  await expect(about).toContainText(NOTE)
  await expect(main(admin).getByRole('region', { name: 'Recent activity' })).toContainText('Active → Paused')

  const saved = await until(
    () => row<{ status: string; status_note: string | null; status_changed_on: string | null }>('SELECT status, status_note, status_changed_on FROM projects WHERE id = ?', id),
    (p) => p?.status === 'paused',
    'SD-26-013 to be Paused',
  )
  expect(saved!.status_note).toBe(NOTE)
  expect(saved!.status_changed_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  await until(changes, (n) => n === before + 1, 'an activity row of kind status')
  const change = await row<{ old_value: string; detail: string }>(
    "SELECT old_value, detail FROM activity WHERE project_id = ? AND kind = 'status' AND new_value = 'Paused' ORDER BY at DESC LIMIT 1",
    id,
  )
  expect(change).toEqual({ old_value: 'Active', detail: NOTE })

  // On the list it sits under Paused now, with its note.
  await admin.goto('/projects?status=paused', { waitUntil: 'networkidle' })
  await expect(main(admin).getByRole('row').filter({ hasText: 'SD-26-013' })).toContainText(NOTE)
})

test('Zoya sees only SD-26-011, no values, no controls, and a 404 for SD-26-009', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/projects', { waitUntil: 'networkidle' })
  expect(await main(zoya).locator('.code').allTextContents()).toEqual(['SD-26-011'])
  expect(await main(zoya).innerText()).not.toContain('₹')
  await expect(main(zoya).getByRole('link', { name: 'Go to Enquiries' })).toHaveCount(0)
  await expect(main(zoya).getByLabel('Manager', { exact: true })).toHaveCount(0)
  await expect(main(zoya).getByLabel('Category', { exact: true })).toHaveCount(0)
  await expect(main(zoya).getByLabel('Client', { exact: true })).toHaveCount(0)
  // The Client is plain text for a Member.
  await expect(main(zoya).getByRole('link', { name: 'Aranya Living' })).toHaveCount(0)

  await main(zoya).getByRole('link', { name: 'Brand and launch' }).click()
  await zoya.waitForURL('**/projects/SD-26-011')
  await expect(main(zoya).getByRole('heading', { name: 'Brand and launch', level: 1 })).toBeVisible()
  await expect(main(zoya).getByText('You see this project because you are on it.')).toBeVisible()
  expect(await main(zoya).innerText()).not.toContain('₹')
  for (const name of ['Edit project', 'Save status', 'Add person', 'Add note', 'Change value', 'Choose contacts']) {
    await expect(main(zoya).getByRole('button', { name }), name).toHaveCount(0)
  }
  await expect(main(zoya).getByRole('region', { name: 'Notes', exact: true })).toHaveCount(0)
  await expect(main(zoya).locator('#ws-branding')).toBeVisible()

  const res = await zoya.goto('/projects/SD-26-009', { waitUntil: 'domcontentloaded' })
  expect(res?.status()).toBe(404)
})
