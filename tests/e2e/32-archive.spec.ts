// Archiving through the screens, and bringing back: a Client, a task and a Deliverable this spec adds itself (no seeded
// row is archived). Each one archived leaves its list, the calendar and search (where search looks: Clients and tasks;
// it has no Deliverables), stays in the database with `archived_at`, is listed by "Show archived", and comes back
// whole when restored. The task and the Deliverable are due today, so this month's calendar shows them.
// Changes shared demo data: adds the Client "Quartz Lane Studio" (a Prospect, live again at the end); on SD-26-015
// (Campaigns) one unassigned task "Proof the launch posters <hex>" (To do, due today) and one Deliverable "Launch
// poster set" (Rohan Das, Not started, due today), both live at the end; and their archive and restore activity rows.
import type { Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { expect, person, row, test, until } from './fixtures'

test.describe.configure({ mode: 'serial' })

const CLIENT = 'Quartz Lane Studio'
const TASK = `Proof the launch posters ${randomBytes(3).toString('hex')}`
const DELIVERABLE = 'Launch poster set'

const todayIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
const main = (page: Page) => page.locator('main')
const archivedAt = async (table: 'clients' | 'tasks' | 'deliverables', id: string) =>
  (await row<{ archived_at: string | null }>(`SELECT archived_at FROM ${table} WHERE id = ?`, id))?.archived_at
/** Whether this month's calendar (the Admin's, every Project) has a link to `href` (a prefix for a Deliverable). */
async function onCalendar(page: Page, href: string, prefix = false): Promise<number> {
  await page.goto('/calendar', { waitUntil: 'networkidle' })
  return main(page).locator(prefix ? `a[href^="${href}"]` : `a[href="${href}"]`).count()
}
/** Whether search for `q` has a link to `href`. */
async function inSearch(page: Page, q: string, href: string): Promise<number> {
  await page.goto(`/search?q=${encodeURIComponent(q)}`, { waitUntil: 'networkidle' })
  await expect(main(page).getByRole('heading', { level: 1, name: 'Search' })).toBeVisible()
  return main(page).locator(`a[href="${href}"]`).count()
}

test('a Client: archived, it leaves the list and search; "Show archived" lists it and restore brings it back', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/clients', { waitUntil: 'networkidle' })
  await main(admin).getByRole('button', { name: 'New client', exact: true }).click()
  const dialog = admin.getByRole('dialog', { name: 'New client' })
  await dialog.getByLabel('Name', { exact: true }).fill(CLIENT)
  await dialog.getByLabel('City', { exact: true }).fill('Kochi')
  await dialog.getByRole('button', { name: 'Add client', exact: true }).click()
  await admin.waitForURL((u) => /^\/clients\/[^/]+$/.test(u.pathname))
  await admin.waitForLoadState('networkidle')
  const id = (await row<{ id: string }>('SELECT id FROM clients WHERE name = ?', CLIENT))!.id
  const href = `/clients/${id}`
  const link = () => main(admin).getByRole('link', { name: CLIENT, exact: true })

  // Live: in the list and in search.
  await admin.goto('/clients', { waitUntil: 'networkidle' })
  await expect(link()).toBeVisible()
  expect(await inSearch(admin, 'Quartz Lane', href)).toBe(1)

  await admin.goto(href, { waitUntil: 'networkidle' })
  await main(admin).getByRole('button', { name: 'Archive client', exact: true }).click()
  await until(() => archivedAt('clients', id), (v) => !!v, 'the Client archived')
  await expect(main(admin).getByRole('button', { name: 'Restore client', exact: true })).toBeVisible()

  await admin.goto('/clients', { waitUntil: 'networkidle' })
  await expect(main(admin).getByRole('link', { name: 'Aranya Living', exact: true })).toBeVisible()
  await expect(link()).toHaveCount(0)
  expect(await inSearch(admin, 'Quartz Lane', href)).toBe(0)
  expect(await row('SELECT name FROM clients WHERE id = ?', id)).toEqual({ name: CLIENT })

  await admin.goto('/clients', { waitUntil: 'networkidle' })
  await main(admin).getByRole('link', { name: 'Show archived', exact: true }).click()
  await admin.waitForURL((u) => u.searchParams.get('archived') === '1')
  await admin.waitForLoadState('networkidle')
  const archivedRow = main(admin).getByRole('row').filter({ has: admin.getByRole('link', { name: CLIENT, exact: true }) })
  await expect(archivedRow).toHaveCount(1)
  await archivedRow.getByRole('button', { name: 'Restore client', exact: true }).click()
  await until(() => archivedAt('clients', id), (v) => v === null, 'the Client restored')

  await admin.goto('/clients', { waitUntil: 'networkidle' })
  await expect(link()).toBeVisible()
  expect(await inSearch(admin, 'Quartz Lane', href)).toBe(1)
})

test('a task: archived, it leaves the list, the calendar and search; "Show archived" lists it and restore brings it back', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/tasks?new=1&project=SD-26-015', { waitUntil: 'networkidle' })
  const dialog = admin.getByRole('dialog', { name: 'New task' })
  await dialog.getByLabel('Workstream', { exact: true }).selectOption({ label: 'Campaigns' })
  await dialog.getByLabel('Title', { exact: true }).fill(TASK)
  await dialog.getByLabel('Due date', { exact: true }).fill(todayIndia())
  await dialog.getByRole('button', { name: 'Add task', exact: true }).click()
  const id = (await until(
    () => row<{ id: string }>("SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = 'SD-26-015' AND t.title = ?", TASK),
    (r) => !!r,
    'the new task',
  ))!.id
  await admin.waitForURL((u) => u.searchParams.get('t') === id)
  const href = `/tasks?t=${id}`
  const list = `/tasks?view=list&q=${encodeURIComponent(TASK)}`
  const inList = async () => {
    await admin.goto(list, { waitUntil: 'networkidle' })
    return main(admin).getByRole('table', { name: 'Tasks', exact: true }).getByRole('link', { name: TASK, exact: true }).count()
  }

  // Live: in the list, on the calendar, in search.
  expect(await inList()).toBe(1)
  expect(await onCalendar(admin, href)).toBe(1)
  expect(await inSearch(admin, TASK, href)).toBe(1)

  await admin.goto(href, { waitUntil: 'networkidle' })
  await main(admin).getByRole('region', { name: TASK, exact: true }).getByRole('button', { name: 'Archive task', exact: true }).click()
  await until(() => archivedAt('tasks', id), (v) => !!v, 'the task archived')
  await admin.waitForURL((u) => !u.searchParams.has('t'))

  expect(await inList()).toBe(0)
  await expect(main(admin).getByText('No tasks match these filters.', { exact: true })).toBeVisible()
  expect(await onCalendar(admin, href)).toBe(0)
  expect(await inSearch(admin, TASK, href)).toBe(0)
  expect(await row('SELECT title, state FROM tasks WHERE id = ?', id)).toEqual({ title: TASK, state: 'todo' })

  await admin.goto(list, { waitUntil: 'networkidle' })
  await main(admin).getByRole('link', { name: 'Show archived', exact: true }).click()
  await admin.waitForURL((u) => u.searchParams.get('archived') === '1')
  await admin.waitForLoadState('networkidle')
  await expect(main(admin).getByRole('heading', { name: 'Archived tasks', exact: true })).toBeVisible()
  await main(admin).getByRole('table', { name: 'Tasks', exact: true }).getByRole('link', { name: TASK, exact: true }).click()
  await admin.waitForURL((u) => u.searchParams.get('t') === id && u.searchParams.get('archived') === '1')
  await admin.waitForLoadState('networkidle')
  await main(admin).getByRole('region', { name: TASK, exact: true }).getByRole('button', { name: 'Restore task', exact: true }).click()
  await until(() => archivedAt('tasks', id), (v) => v === null, 'the task restored')

  expect(await inList()).toBe(1)
  expect(await onCalendar(admin, href)).toBe(1)
  expect(await inSearch(admin, TASK, href)).toBe(1)
})

test('a Deliverable: archived, it leaves the Project page and the calendar; "Show archived" lists it and restore brings it back', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/projects/SD-26-015', { waitUntil: 'networkidle' })
  const camp = main(admin).locator('#ws-campaigns')
  await camp.getByRole('button', { name: 'Add deliverable' }).click()
  const add = admin.getByRole('dialog', { name: 'Add a deliverable to Campaigns' })
  await add.getByLabel('Deliverable', { exact: true }).fill(DELIVERABLE)
  await add.getByLabel('Owner', { exact: true }).selectOption({ label: 'Rohan Das' })
  await add.getByLabel('Due date', { exact: true }).fill(todayIndia())
  await add.getByRole('button', { name: 'Add deliverable' }).click()
  await expect(add).toBeHidden()
  const line = camp.getByRole('row').filter({ hasText: DELIVERABLE })
  await expect(line).toContainText('Rohan Das')
  const id = (await until(
    () => row<{ id: string }>(
      `SELECT d.id FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id
        WHERE p.code = 'SD-26-015' AND d.name = ?`,
      DELIVERABLE,
    ),
    (r) => !!r,
    'the new Deliverable',
  ))!.id
  const href = `/projects/SD-26-015?d=${id}`
  expect(await onCalendar(admin, href, true)).toBe(1)

  await admin.goto('/projects/SD-26-015', { waitUntil: 'networkidle' })
  await line.getByRole('button', { name: 'Edit', exact: true }).click()
  await admin.getByRole('dialog', { name: `Edit ${DELIVERABLE}` }).getByRole('button', { name: 'Archive deliverable' }).click()
  await expect(line).toHaveCount(0)
  await until(() => archivedAt('deliverables', id), (v) => !!v, 'the Deliverable archived')
  await admin.reload({ waitUntil: 'networkidle' })
  await expect(line).toHaveCount(0)
  expect(await onCalendar(admin, href, true)).toBe(0)
  expect(await row('SELECT name, state FROM deliverables WHERE id = ?', id)).toEqual({ name: DELIVERABLE, state: 'not_started' })

  await admin.goto('/projects/SD-26-015', { waitUntil: 'networkidle' })
  await main(admin).getByRole('link', { name: 'Show archived' }).click()
  await admin.waitForURL((u) => u.searchParams.get('archived') === '1')
  await admin.waitForLoadState('networkidle')
  await expect(line.getByText('Archived', { exact: true })).toBeVisible()
  await line.getByRole('button', { name: `Restore ${DELIVERABLE}` }).click()
  await expect(line.getByText('Archived', { exact: true })).toHaveCount(0)
  await until(() => archivedAt('deliverables', id), (v) => v === null, 'the Deliverable restored')

  await admin.goto('/projects/SD-26-015', { waitUntil: 'networkidle' })
  await expect(line).toContainText('Rohan Das')
  expect(await onCalendar(admin, href, true)).toBe(1)
})
