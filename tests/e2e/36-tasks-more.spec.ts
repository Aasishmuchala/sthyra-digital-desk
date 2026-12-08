// More of the Tasks screen (Wave 14, lane T). Zoya Fernandes (a Member) adds a subtask under her own task, ticks it,
// opens it from its title (the page's other filters kept), finds her task named as a link back and no "Add subtask",
// and archives it again. Ishaan Rao's List view filters by State. On a Project of this spec's own, Meera Pillai
// (Manager) adds a task to a Social Media Retainer with a Stage and "Repeats every cycle" (no tick on a Fixed-scope
// Workstream), moves it and changes its Stage and due date, and its panel's History lists each change; a starter task
// copied from the Branding Template shows its Department; Ishaan sees
// "Remove" on other people's comments and removes Meera's; "Create it now" copies the repeating task into the next Cycle.
// Changes shared demo data: Zoya's subtask under "Icon set for the website" (Done, then archived; its activity rows).
// Adds the Client "Tamarind Row", its Enquiry "Tamarind Row launch" (Won) and the Project made from it (Active, Branding
// Fixed-scope, Social Media a Retainer with this month's Cycle and next month's), the task "Monthly content calendar" in
// both Cycles, one archived comment, one archived subtask of it, and their activity rows. Nothing else seeded is changed.
import { randomBytes } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, person, row, rows, test, until } from './fixtures'

test.describe.configure({ mode: 'serial' })

const ICON = 'Icon set for the website'
const FIX = 'Fix form validation on the enquiry page'
const CLIENT = 'Tamarind Row'
const ENQUIRY = 'Tamarind Row launch'
const TASK = 'Monthly content calendar'

const main = (page: Page) => page.locator('main')
const idOf = async (title: string) => (await row<{ id: string }>('SELECT id FROM tasks WHERE title = ?', title))!.id
let code = ''

test('Zoya ticks a subtask of her own task, opens it from its title and goes back to her task', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  const icon = await idOf(ICON)
  const sub = `Export the icons as SVG ${randomBytes(3).toString('hex')}`
  await zoya.goto(`/tasks?view=list&due=all&t=${icon}`, { waitUntil: 'networkidle' })
  const panel = main(zoya).getByRole('region', { name: ICON, exact: true })
  await panel.getByLabel('New subtask', { exact: true }).fill(sub)
  await panel.getByRole('button', { name: 'Add subtask', exact: true }).click()
  const made = await until(
    () => row<{ id: string; assignee_id: string | null; parent_id: string }>('SELECT id, assignee_id, parent_id FROM tasks WHERE title = ?', sub),
    (r) => !!r,
    'the subtask',
  )
  expect(made).toMatchObject({ assignee_id: null, parent_id: icon })

  // Unassigned, it is hers to tick as the parent's assignee.
  const line = panel.getByRole('list', { name: 'Subtasks of this task' }).getByRole('listitem').filter({ hasText: sub })
  // The tick follows the saved state (it is redrawn from the page), so it is clicked, then read back.
  await line.getByRole('checkbox', { name: `Done: ${sub}` }).click()
  await until(() => row<{ state: string }>('SELECT state FROM tasks WHERE id = ?', made!.id), (r) => r?.state === 'done', 'the subtask Done')
  await expect(line.getByRole('checkbox', { name: `Done: ${sub}` })).toBeChecked()
  await expect(panel.getByRole('alert')).toHaveCount(0)

  // Its title opens its own panel over the same view.
  const link = line.getByRole('link', { name: sub, exact: true })
  const href = await link.getAttribute('href')
  expect(href).toContain('view=list')
  expect(href).toContain('due=all')
  await link.click()
  await zoya.waitForURL((u) => u.searchParams.get('t') === made!.id && u.searchParams.get('view') === 'list')
  await zoya.waitForLoadState('networkidle')
  const subPanel = main(zoya).getByRole('region', { name: sub, exact: true })
  await expect(subPanel).toBeVisible()
  await expect(subPanel.getByLabel('State', { exact: true })).toHaveValue('done')
  await expect(subPanel.getByRole('button', { name: 'Add subtask' })).toHaveCount(0)
  await expect(subPanel.getByLabel('New subtask')).toHaveCount(0)
  // Its History has her move.
  await expect(subPanel.getByRole('table', { name: 'History of this task' })).toContainText('Zoya Fernandes moved a task')
  await expect(subPanel.getByRole('table', { name: 'History of this task' })).toContainText('To do → Done')

  // The subtask names its task as a link back; archiving her own subtask puts the demo back.
  await subPanel.getByRole('button', { name: 'Archive task', exact: true }).click()
  await until(() => row<{ archived_at: string | null }>('SELECT archived_at FROM tasks WHERE id = ?', made!.id), (r) => !!r?.archived_at, 'the subtask archived')
  await zoya.goto(`/tasks?view=list&t=${made!.id}`, { waitUntil: 'networkidle' })
  await main(zoya).getByRole('region', { name: sub, exact: true }).getByRole('link', { name: ICON, exact: true }).click()
  await zoya.waitForURL((u) => u.searchParams.get('t') === icon)
  await zoya.waitForLoadState('networkidle')
  await expect(main(zoya).getByRole('region', { name: ICON, exact: true })).toBeVisible()
  await expect(main(zoya).getByRole('region', { name: ICON, exact: true }).getByRole('list', { name: 'Subtasks of this task' })).toHaveCount(0)
})

test("Ishaan's List view filters by State", async ({ as }) => {
  const page = await as(person('admin'))
  await page.goto('/tasks?view=list', { waitUntil: 'networkidle' })
  const filters = main(page).getByRole('form', { name: 'Filter tasks' })
  const state = filters.getByLabel('State', { exact: true })
  expect(await state.locator('option').allTextContents()).toEqual(['All states', 'To do', 'In progress', 'In review', 'Done'])
  await state.selectOption({ label: 'In review' })
  await filters.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.waitForURL((u) => u.searchParams.get('state') === 'in_review' && u.searchParams.get('view') === 'list')
  await page.waitForLoadState('networkidle')
  const want = await rows<{ title: string }>(
    `SELECT t.title FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
      WHERE t.state = 'in_review' AND t.archived_at IS NULL AND p.archived_at IS NULL AND w.archived_at IS NULL
        AND p.status IN ('active', 'paused') AND (t.parent_id IS NULL OR t.assignee_id IS NOT NULL)`,
  )
  expect(want.length).toBeGreaterThan(0)
  const list = main(page).getByRole('table', { name: 'Tasks', exact: true })
  await expect(list.locator('tbody tr')).toHaveCount(want.length)
  expect((await list.locator('tbody tr td:first-child b').allTextContents()).sort()).toEqual(want.map((r) => r.title).sort())
  await expect(main(page).getByRole('form', { name: 'Filter tasks' }).getByLabel('State', { exact: true })).toHaveValue('in_review')
  // The board has no State select.
  await page.goto('/tasks', { waitUntil: 'networkidle' })
  await expect(main(page).getByRole('form', { name: 'Filter tasks' }).getByLabel('State', { exact: true })).toHaveCount(0)
})

test('Meera makes a Retainer of her own and adds a repeating task with a Stage', async ({ as }) => {
  test.setTimeout(120_000)
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/clients', { waitUntil: 'networkidle' })
  await main(meera).getByRole('button', { name: 'New client', exact: true }).click()
  const newClient = meera.getByRole('dialog', { name: 'New client' })
  await newClient.getByLabel('Name', { exact: true }).fill(CLIENT)
  await newClient.getByRole('button', { name: 'Add client', exact: true }).click()
  await meera.waitForURL((u) => /^\/clients\/[^/]+$/.test(u.pathname))
  await meera.waitForLoadState('networkidle')
  const clientId = (await row<{ id: string }>('SELECT id FROM clients WHERE name = ?', CLIENT))!.id
  await main(meera).getByRole('link', { name: 'New enquiry', exact: true }).click()
  await meera.waitForURL((u) => u.pathname === '/enquiries' && u.searchParams.get('new') === clientId)
  const add = meera.getByRole('dialog', { name: 'New enquiry' })
  await expect(add).toBeVisible()
  await add.getByLabel('Title', { exact: true }).fill(ENQUIRY)
  await add.getByRole('group', { name: 'Categories' }).getByLabel('Branding', { exact: true }).check()
  await add.getByRole('group', { name: 'Categories' }).getByLabel('Social Media', { exact: true }).check()
  await add.getByRole('button', { name: 'Add enquiry', exact: true }).click()
  await expect(add).toBeHidden()
  const enquiryId = (await until(() => row<{ id: string }>('SELECT id FROM enquiries WHERE client_id = ? AND title = ?', clientId, ENQUIRY), (e) => !!e, 'the Enquiry'))!.id
  await meera.goto(`/enquiries?e=${enquiryId}`, { waitUntil: 'networkidle' })
  await main(meera).getByRole('region', { name: ENQUIRY, exact: true }).getByRole('button', { name: 'Mark as Won' }).click()
  const won = meera.getByRole('dialog', { name: 'Mark as Won' })
  await won.getByRole('group', { name: 'Branding', exact: true }).getByLabel('Fixed-scope', { exact: true }).check()
  await won.getByRole('group', { name: 'Social Media', exact: true }).getByLabel('Retainer', { exact: true }).check()
  await Promise.all([
    meera.waitForURL((u) => /^\/projects\/SD-\d{2}-\d{3}$/.test(u.pathname), { timeout: 15_000 }),
    won.getByRole('button', { name: 'Create the project' }).click(),
  ])
  code = new URL(meera.url()).pathname.split('/').pop()!

  await meera.goto(`/tasks?new=1&project=${code}`, { waitUntil: 'networkidle' })
  const dialog = meera.getByRole('dialog', { name: 'New task' })
  await expect(dialog).toBeVisible()
  // A Fixed-scope Workstream's task does not repeat: no tick there.
  await dialog.getByLabel('Workstream', { exact: true }).selectOption({ label: 'Branding' })
  await expect(dialog.getByLabel('Repeats every cycle')).toHaveCount(0)
  // The Stage select lists the chosen Workstream's own Stages.
  expect((await dialog.getByLabel('Stage', { exact: true }).locator('option').allTextContents()).slice(0, 3)).toEqual(['None', 'Onboarding', 'Discovery'])
  await dialog.getByLabel('Workstream', { exact: true }).selectOption({ label: 'Social Media · Retainer' })
  const stage = dialog.getByLabel('Stage', { exact: true })
  expect(await stage.locator('option').allTextContents()).toEqual(['None', 'Planning', 'Production', 'Scheduling', 'Publishing', 'Reporting'])
  await stage.selectOption({ label: 'Production' })
  await dialog.getByLabel('Title', { exact: true }).fill(TASK)
  await dialog.getByLabel('Repeats every cycle').check()
  await dialog.getByRole('button', { name: 'Add task', exact: true }).click()
  const made = await until(
    () =>
      row<{ id: string; recurring: number; stage: string; month: string }>(
        `SELECT t.id, t.recurring, s.name AS stage, c.month FROM tasks t JOIN projects p ON p.id = t.project_id
           JOIN workstream_stages s ON s.id = t.stage_id JOIN cycles c ON c.id = t.cycle_id WHERE p.code = ? AND t.title = ?`,
        code,
        TASK,
      ),
    (r) => !!r,
    'the repeating task',
  )
  expect(made).toMatchObject({ recurring: 1, stage: 'Production' })
  await meera.waitForURL((u) => u.searchParams.get('t') === made!.id)
  await meera.waitForLoadState('networkidle')
  await expect(main(meera).getByRole('region', { name: TASK, exact: true })).toContainText('Stage Production')
  // A task made by hand has no Department line.
  await expect(main(meera).getByRole('region', { name: TASK, exact: true }).getByRole('term').filter({ hasText: /^Department$/ })).toHaveCount(0)

  // A starter task copied from the Branding Template keeps its Template task's Department, shown in its panel.
  const starter = (await row<{ id: string; department: string }>(
    `SELECT t.id, t.department FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
      WHERE p.code = ? AND w.category = 'branding' AND t.title = 'Run the kick-off call'`,
    code,
  ))!
  expect(starter.department).toBe('creative')
  await meera.goto(`/tasks?t=${starter.id}`, { waitUntil: 'networkidle' })
  const facts = main(meera).getByRole('region', { name: 'Run the kick-off call', exact: true }).locator('dl.facts')
  await expect(facts.locator('div').filter({ has: meera.getByRole('term').filter({ hasText: /^Department$/ }) }).getByRole('definition')).toHaveText('Creative')
})

test("the task's History lists its move and its date change; Edit task changes the Stage and keeps the tick", async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  const id = (await row<{ id: string }>('SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = ? AND t.title = ?', code, TASK))!.id
  await meera.goto(`/tasks?t=${id}`, { waitUntil: 'networkidle' })
  const panel = main(meera).getByRole('region', { name: TASK, exact: true })
  await expect(panel.getByText('Nothing recorded yet.', { exact: true })).toBeVisible()
  await panel.getByLabel('State', { exact: true }).selectOption('in_progress')
  await until(() => row<{ state: string }>('SELECT state FROM tasks WHERE id = ?', id), (r) => r?.state === 'in_progress', 'the task In progress')

  await panel.getByRole('button', { name: 'Edit task', exact: true }).click()
  const edit = meera.getByRole('dialog', { name: 'Edit task' })
  await expect(edit.getByLabel('Stage', { exact: true })).toHaveValue((await row<{ stage_id: string }>('SELECT stage_id FROM tasks WHERE id = ?', id))!.stage_id)
  await expect(edit.getByLabel('Repeats every cycle')).toBeChecked()
  await edit.getByLabel('Stage', { exact: true }).selectOption({ label: 'Planning' })
  await edit.getByLabel('Due date', { exact: true }).fill('2027-02-15')
  await edit.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(edit).toBeHidden()
  expect(
    await until(
      () => row<{ stage: string; due_on: string; recurring: number }>('SELECT s.name AS stage, t.due_on, t.recurring FROM tasks t JOIN workstream_stages s ON s.id = t.stage_id WHERE t.id = ?', id),
      (r) => r?.stage === 'Planning',
      'the task at Planning',
    ),
  ).toEqual({ stage: 'Planning', due_on: '2027-02-15', recurring: 1 })

  await meera.reload({ waitUntil: 'networkidle' })
  const history = main(meera).getByRole('region', { name: TASK, exact: true }).getByRole('table', { name: 'History of this task' })
  await expect(history.getByRole('row')).toHaveCount(2)
  await expect(history.getByRole('row').nth(0)).toContainText('Meera Pillai changed the due date')
  await expect(history.getByRole('row').nth(0)).toContainText('none → 15 Feb')
  await expect(history.getByRole('row').nth(1)).toContainText('Meera Pillai moved a task')
  await expect(history.getByRole('row').nth(1)).toContainText('To do → In progress')
})

test('Ishaan sees "Remove" on other people\'s comments and removes Meera\'s; the Project page reads the move', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  const ishaan = await as(person('admin'))
  const id = (await row<{ id: string }>('SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = ? AND t.title = ?', code, TASK))!.id
  const words = 'The festive posts go first this month.'
  await meera.goto(`/tasks?t=${id}`, { waitUntil: 'networkidle' })
  const mine = main(meera).getByRole('region', { name: TASK, exact: true })
  await mine.getByLabel('Your comment', { exact: true }).fill(words)
  await mine.getByRole('button', { name: 'Comment', exact: true }).click()
  const comment = await until(() => row<{ id: string }>('SELECT id FROM task_comments WHERE task_id = ? AND body = ?', id, words), (r) => !!r, 'the comment')

  // On a seeded task, every comment has its Remove for the Admin, and only his own would have Edit.
  await ishaan.goto(`/tasks?t=${await idOf(FIX)}`, { waitUntil: 'networkidle' })
  const fix = main(ishaan).getByRole('region', { name: FIX, exact: true }).getByRole('list', { name: 'Comments on this task' })
  await expect(fix.getByRole('button', { name: 'Remove the comment by Nikhil Verma', exact: true })).toHaveCount(2)
  await expect(fix.getByRole('button', { name: 'Remove the comment by Meera Pillai', exact: true })).toHaveCount(1)
  await expect(fix.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)

  await ishaan.goto(`/tasks?t=${id}`, { waitUntil: 'networkidle' })
  const theirs = main(ishaan).getByRole('region', { name: TASK, exact: true })
  await theirs.getByRole('button', { name: 'Remove the comment by Meera Pillai', exact: true }).click()
  await until(() => row<{ archived_at: string | null }>('SELECT archived_at FROM task_comments WHERE id = ?', comment!.id), (r) => !!r?.archived_at, 'the comment removed')
  await expect(theirs.getByText(words)).toHaveCount(0)

  // The Project's Recent activity (the Admin sees kind other) words the move once, with its two states.
  await ishaan.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  const recent = main(ishaan).getByRole('table', { name: 'Recent activity on this project' })
  await expect(recent.getByRole('row').filter({ hasText: 'Meera Pillai moved a task' })).toContainText(`${TASK}, To do → In progress`)
})

test('"Create it now" copies the repeating task into the next Cycle', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  const inCycles = () =>
    rows<{ month: string; recurring: number }>(
      `SELECT c.month, t.recurring FROM tasks t JOIN cycles c ON c.id = t.cycle_id JOIN projects p ON p.id = t.project_id
        WHERE p.code = ? AND t.title = ? ORDER BY c.month`,
      code,
      TASK,
    )
  expect(await inCycles()).toHaveLength(1)
  await main(meera).locator('#ws-social_media').getByRole('button', { name: 'Create it now', exact: true }).click()
  const both = await until(inCycles, (r) => r.length === 2, 'the task in the next Cycle')
  expect(both.map((r) => r.recurring)).toEqual([1, 1])
  expect(both[1].month > both[0].month).toBe(true)

  // A subtask goes into each Cycle with its task, so its own "Edit task" has no "Repeats every cycle" to tick.
  const first = (await row<{ id: string }>(
    `SELECT t.id FROM tasks t JOIN cycles c ON c.id = t.cycle_id JOIN projects p ON p.id = t.project_id
      WHERE p.code = ? AND t.title = ? ORDER BY c.month LIMIT 1`,
    code,
    TASK,
  ))!.id
  const sub = 'Collect the festival dates'
  await meera.goto(`/tasks?t=${first}`, { waitUntil: 'networkidle' })
  const panel = main(meera).getByRole('region', { name: TASK, exact: true })
  await panel.getByLabel('New subtask', { exact: true }).fill(sub)
  await panel.getByRole('button', { name: 'Add subtask', exact: true }).click()
  const made = await until(() => row<{ id: string }>('SELECT id FROM tasks WHERE title = ? AND parent_id = ?', sub, first), (r) => !!r, 'the subtask')
  await meera.goto(`/tasks?t=${made!.id}`, { waitUntil: 'networkidle' })
  const subPanel = main(meera).getByRole('region', { name: sub, exact: true })
  await subPanel.getByRole('button', { name: 'Edit task', exact: true }).click()
  const edit = meera.getByRole('dialog', { name: 'Edit task' })
  await expect(edit.getByLabel('Stage', { exact: true })).toBeVisible()
  await expect(edit.getByLabel('Repeats every cycle')).toHaveCount(0)
  await meera.keyboard.press('Escape')
  await expect(edit).toBeHidden()
  await subPanel.getByRole('button', { name: 'Archive task', exact: true }).click()
  await until(() => row<{ archived_at: string | null }>('SELECT archived_at FROM tasks WHERE id = ?', made!.id), (r) => !!r?.archived_at, 'the subtask archived')
})
