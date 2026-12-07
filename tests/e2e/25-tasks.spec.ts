// The Tasks screen: the "Overdue" view, a task's panel (subtasks, comments, what it blocks), a Member's "My tasks"
// with the card's state control, and "New task" telling the person it is for. Dates on the seeded desk move with the
// real day, so no date is asserted.
// Changes shared demo data: Zoya Fernandes's "Icon set for the website" goes to In progress and back to To do (two
// audit rows); Ishaan Rao adds one task for Zoya on SD-26-011 (Branding), which gives her a notice and a held
// 'task-assigned' email. Steps run in order: the test that counts Zoya's two tasks comes before the one that adds hers.
import { randomBytes } from 'node:crypto'
import { expect, person, row, rows, test, until, userId } from './fixtures'

test.describe.configure({ mode: 'serial' })

const FIX = 'Fix form validation on the enquiry page'
const OVERDUE = [FIX, 'Chase product photographs', 'Export logo files for review']
const ICON = 'Icon set for the website'
const ZOYA_TASKS = ['Illustrations for the brand pattern', ICON]

const stateOf = async (title: string) => (await row<{ state: string }>('SELECT state FROM tasks WHERE title = ?', title))!.state
const idOf = async (title: string) => (await row<{ id: string }>('SELECT id FROM tasks WHERE title = ?', title))!.id

test("Ishaan's Overdue view shows exactly the three overdue tasks", async ({ as }) => {
  const page = await as(person('admin'))
  await page.goto('/tasks', { waitUntil: 'networkidle' })
  const main = page.locator('main')
  // An Admin opens on everyone's tasks.
  await expect(main.getByRole('navigation', { name: 'Show' }).getByRole('link', { name: 'Everyone', exact: true })).toHaveAttribute('aria-current', 'page')
  await main.getByRole('navigation', { name: 'Due' }).getByRole('link', { name: 'Overdue', exact: true }).click()
  await page.waitForURL((u) => u.searchParams.get('due') === 'overdue')
  await page.waitForLoadState('networkidle')
  await expect(main.getByRole('navigation', { name: 'Due' }).getByRole('link', { name: 'Overdue', exact: true })).toHaveAttribute('aria-current', 'page')
  const board = main.getByRole('region', { name: 'Board', exact: true })
  await expect(board.locator('article')).toHaveCount(3)
  expect((await board.locator('article .card-open').allTextContents()).map((t) => t.trim()).sort()).toEqual([...OVERDUE].sort())
  // Each says how late it is, in the one red there is.
  for (const title of OVERDUE) {
    const card = board.locator('article').filter({ has: page.getByRole('link', { name: title, exact: true }) })
    await expect(card.locator('.late')).toContainText('late')
  }
})

test('the panel of "Fix form validation on the enquiry page" shows its subtasks, comments and what it blocks', async ({ as }) => {
  const page = await as(person('admin'))
  const id = await idOf(FIX)
  await page.goto('/tasks?due=overdue', { waitUntil: 'networkidle' })
  const main = page.locator('main')
  await main.getByRole('region', { name: 'Board', exact: true }).getByRole('link', { name: FIX, exact: true }).click()
  await page.waitForURL((u) => u.searchParams.get('t') === id && u.searchParams.get('due') === 'overdue')
  await page.waitForLoadState('networkidle')
  const panel = main.getByRole('region', { name: FIX, exact: true })
  await expect(panel).toBeVisible()
  const subtasks = panel.getByRole('list', { name: 'Subtasks of this task' }).getByRole('listitem')
  await expect(subtasks).toHaveCount(4)
  await expect(subtasks.filter({ hasText: 'Check the email format' })).toHaveCount(1)
  await expect(panel.getByRole('list', { name: 'Comments on this task' }).getByRole('listitem')).toHaveCount(3)
  await expect(panel.getByRole('table', { name: 'Tasks this task blocks' })).toContainText('Cross-browser check on Safari and Firefox')
  // The Admin may give it to someone else; the panel says who has it now.
  await expect(panel.getByLabel('Assignee', { exact: true })).toHaveValue(await userId('Nikhil Verma'))
  await expect(panel.getByLabel('State', { exact: true })).toHaveValue('in_progress')
  // Close keeps the view and shuts the panel.
  await panel.getByRole('link', { name: 'Close', exact: true }).click()
  await page.waitForURL((u) => !u.searchParams.has('t') && u.searchParams.get('due') === 'overdue')
  await expect(main.getByRole('region', { name: FIX, exact: true })).toHaveCount(0)
})

test('Zoya opens on My tasks with her two tasks, moves one with its state control, and sees no other project', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/tasks', { waitUntil: 'networkidle' })
  const main = zoya.locator('main')
  await expect(main.getByRole('navigation', { name: 'Show' }).getByRole('link', { name: 'My tasks', exact: true })).toHaveAttribute('aria-current', 'page')
  const board = main.getByRole('region', { name: 'Board', exact: true })
  await expect(board.locator('article')).toHaveCount(2)
  expect((await board.locator('article .card-open').allTextContents()).map((t) => t.trim()).sort()).toEqual([...ZOYA_TASKS].sort())
  await expect(board.getByRole('region', { name: 'To do', exact: true }).getByRole('link', { name: ICON, exact: true })).toBeVisible()

  // The card's own control (it is what works on a phone).
  expect(await stateOf(ICON)).toBe('todo')
  await board.getByLabel(`State of ${ICON}`, { exact: true }).selectOption('in_progress')
  await until(() => stateOf(ICON), (s) => s === 'in_progress', 'the icon set to be In progress')
  await expect(board.getByRole('region', { name: 'In progress', exact: true }).getByRole('link', { name: ICON, exact: true })).toBeVisible()
  await expect(board.getByRole('region', { name: 'To do', exact: true }).getByRole('link', { name: ICON, exact: true })).toHaveCount(0)
  await expect(main.getByRole('alert')).toHaveCount(0)

  // Her panel: she may change the state, but there is no assignee control.
  await board.getByRole('link', { name: ICON, exact: true }).click()
  await zoya.waitForURL((u) => u.searchParams.has('t'))
  await zoya.waitForLoadState('networkidle')
  const panel = main.getByRole('region', { name: ICON, exact: true })
  await expect(panel).toContainText('Zoya Fernandes')
  await expect(main.getByLabel('Assignee', { exact: true })).toHaveCount(0)
  await expect(panel.getByLabel('State', { exact: true })).toHaveValue('in_progress')
  // Back to To do, as the demo starts.
  await panel.getByLabel('State', { exact: true }).selectOption('todo')
  await until(() => stateOf(ICON), (s) => s === 'todo', 'the icon set to be To do again')

  // "New task" offers her only herself.
  await zoya.goto('/tasks?new=1&project=SD-26-011', { waitUntil: 'networkidle' })
  const dialog = zoya.getByRole('dialog', { name: 'New task' })
  await expect(dialog).toBeVisible()
  const assignee = dialog.getByLabel('Assignee', { exact: true })
  await expect(assignee.locator('option')).toHaveCount(1)
  await expect(assignee.locator('option')).toHaveText('Zoya Fernandes (you)')

  // A Project she is not on shows her nothing, whoever's tasks she asks for.
  for (const path of ['/tasks?project=SD-26-009', '/tasks?project=SD-26-009&who=all&due=all']) {
    await zoya.goto(path, { waitUntil: 'networkidle' })
    await expect(main.locator('article')).toHaveCount(0)
    await expect(main.getByText('No tasks match these filters.', { exact: true })).toBeVisible()
  }
})

test('a new task for Zoya on SD-26-011 gives her a notice and a held email', async ({ as }) => {
  const page = await as(person('admin'))
  const zoya = person('member', 'Zoya')
  const zoyaId = await userId('Zoya Fernandes')
  const title = `Pattern swatches for print ${randomBytes(3).toString('hex')}`
  await page.goto('/tasks', { waitUntil: 'networkidle' })
  await page.locator('main').getByRole('button', { name: 'New task', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New task' })
  await expect(dialog).toBeVisible()
  // The Project comes first.
  await dialog.getByLabel('Project', { exact: true }).selectOption('SD-26-011')
  await dialog.getByRole('button', { name: 'Next', exact: true }).click()
  await page.waitForURL((u) => u.searchParams.get('new') === '1' && u.searchParams.get('project') === 'SD-26-011')
  await page.waitForLoadState('networkidle')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Workstream', { exact: true }).selectOption({ label: 'Branding' })
  await dialog.getByLabel('Title', { exact: true }).fill(title)
  await dialog.getByLabel('Assignee', { exact: true }).selectOption({ label: 'Zoya Fernandes' })
  await dialog.getByLabel('Priority', { exact: true }).selectOption('high')
  await dialog.getByRole('button', { name: 'Add task', exact: true }).click()

  const made = await until(
    () => row<{ id: string; assignee_id: string; priority: string; code: string; category: string }>(
      `SELECT t.id, t.assignee_id, t.priority, p.code, w.category FROM tasks t JOIN projects p ON p.id = t.project_id
         JOIN workstreams w ON w.id = t.workstream_id WHERE t.title = ?`,
      title,
    ),
    (r) => !!r,
    'the new task',
  )
  expect(made).toMatchObject({ assignee_id: zoyaId, priority: 'high', code: 'SD-26-011', category: 'branding' })
  // The dialog shuts and the new task's panel opens.
  await page.waitForURL((u) => u.searchParams.get('t') === made!.id && !u.searchParams.has('new'))
  await expect(page.getByRole('dialog', { name: 'New task' })).toBeHidden()
  await expect(page.locator('main').getByRole('region', { name: title, exact: true })).toBeVisible()

  const notices = await until(
    () => rows<{ title: string; href: string }>("SELECT title, href FROM notices WHERE user_id = ? AND kind = 'task-assigned' AND href = ?", zoyaId, `/tasks?t=${made!.id}`),
    (r) => r.length === 1,
    "Zoya's notice",
  )
  expect(notices[0].title).toBe(`New task: ${title}`)
  const emails = await until(
    () => rows<{ status: string; subject: string }>("SELECT status, subject FROM outbox WHERE to_email = ? AND kind = 'task-assigned' AND subject = ?", zoya.email, `New task: ${title}`),
    (r) => r.length === 1,
    "Zoya's email",
  )
  expect(emails[0].status).toBe('held')
})

test('at phone width the board and the panel stay inside the screen', async ({ as }) => {
  const page = await as(person('admin'))
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto(`/tasks?t=${await idOf(FIX)}`, { waitUntil: 'networkidle' })
  await expect(page.locator('main').getByRole('region', { name: FIX, exact: true })).toBeVisible()
  const { scroll, view } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: window.innerWidth }))
  expect(scroll, 'no sideways scroll at 390 px').toBeLessThanOrEqual(view)
})
