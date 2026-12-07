// The Templates editor in Settings (app/settings/templates): the seven Categories listed with their counts, one
// Template edited row by row, a due day the library refuses, an unknown Category, and a Member sent away.
// Changes shared demo data: the Website Template's Stage "QA" is named "Testing" from here on, and it gains the Stage
// "Aftercare" (last) and the starter task "Check the cookie banner" (Stage Testing, Development, Days 3). Workstreams
// already made from it are not touched.
import type { Page } from '@playwright/test'
import { expect, person, row, rows, test, until } from './fixtures'

const CATEGORY_NAMES = ['Branding', 'Website', 'Social Media', 'Campaigns', 'Performance Marketing', 'Branding Strategy', 'Brand Experience']
const TASK = 'Check the cookie banner'
const NEW_STAGE = 'Aftercare'
const BAD_DUE = 'Write the day as a number, or "Next 3" for a retainer.'

const main = (page: Page) => page.locator('main')
const section = (page: Page, name: string) => main(page).getByRole('region', { name })
const websiteStages = () =>
  rows<{ id: string; name: string; what_happens: string | null; finished_when: string | null }>(
    "SELECT id, name, what_happens, finished_when FROM template_stages WHERE category = 'website' AND archived_at IS NULL ORDER BY sort, id",
  )

test('the list shows the seven Categories with their kind, and links to each Template', async ({ as }) => {
  const kabir = await as(person('manager', 'Kabir'))
  await kabir.goto('/settings/templates', { waitUntil: 'networkidle' })
  await expect(main(kabir).getByRole('heading', { name: 'Templates', level: 1 })).toBeVisible()
  await expect(main(kabir).getByText('Changes affect new workstreams only.', { exact: true })).toBeVisible()
  const list = section(kabir, 'Categories')
  for (const name of CATEGORY_NAMES) await expect(list.getByRole('link', { name, exact: true })).toBeVisible()
  const social = list.getByRole('row').filter({ has: kabir.getByRole('link', { name: 'Social Media', exact: true }) })
  await expect(social).toContainText('Retainer')
  const website = list.getByRole('row').filter({ has: kabir.getByRole('link', { name: 'Website', exact: true }) })
  await expect(website).toContainText('Fixed-scope')

  await list.getByRole('link', { name: 'Website', exact: true }).click()
  await expect(kabir).toHaveURL(/\/settings\/templates\/website$/)
  await expect(main(kabir).getByRole('heading', { name: 'Website', level: 1 })).toBeVisible()
  await expect(main(kabir).getByText('Changes affect new workstreams only.', { exact: true })).toBeVisible()
  await expect(section(kabir, 'Kind').getByRole('button', { name: 'Fixed-scope', exact: true })).toHaveAttribute('aria-pressed', 'true')

  // A Retainer's Template has "Day of month" and its "First Cycle only" tasks.
  await kabir.goto('/settings/templates/social_media', { waitUntil: 'networkidle' })
  await expect(section(kabir, 'Starter tasks').getByRole('columnheader', { name: 'Day of month', exact: true })).toBeVisible()
  await expect(section(kabir, 'Starter tasks').getByLabel('Day of month, Pull the month\'s numbers', { exact: true })).toHaveValue('Next 2')
  await expect(section(kabir, 'First Cycle only').getByLabel('Task, Get partner access to the Meta business account, LinkedIn page and YouTube channel', { exact: true })).toBeVisible()

  // An unknown Category is not found.
  const res = await kabir.goto('/settings/templates/nothing-here', { waitUntil: 'networkidle' })
  expect(res?.status()).toBe(404)
})

test('a Manager renames a Stage, adds a Stage and a task; Workstreams already made keep their Stages', async ({ as }) => {
  const kabir = await as(person('manager', 'Kabir'))
  await kabir.goto('/settings/templates/website', { waitUntil: 'networkidle' })

  // Rename "QA" to "Testing" with that row's "Save".
  const stages = section(kabir, 'Stages')
  const qa = stages.getByRole('row').filter({ has: kabir.getByLabel('Name, QA', { exact: true }) })
  await qa.getByLabel('Name, QA', { exact: true }).fill('Testing')
  await qa.getByRole('button', { name: 'Save', exact: true }).click()
  await until(async () => (await websiteStages()).map((s) => s.name), (n) => n.includes('Testing') && !n.includes('QA'), 'the Stage to be renamed')
  await expect(stages.getByLabel('Name, Testing', { exact: true })).toHaveValue('Testing')

  // Add a Stage: it goes last.
  await stages.getByRole('button', { name: 'Add a Stage', exact: true }).click()
  const addStage = kabir.getByRole('dialog', { name: 'Add a Stage' })
  await addStage.getByLabel('Name', { exact: true }).fill(NEW_STAGE)
  await addStage.getByLabel('What happens', { exact: true }).fill('Check the site a month after launch')
  await addStage.getByLabel('Finished when', { exact: true }).fill('Aftercare notes sent')
  await addStage.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(addStage).toBeHidden()
  const after = await until(websiteStages, (s) => s.some((x) => x.name === NEW_STAGE), 'the new Stage')
  expect(after.map((s) => s.name)).toEqual(['Onboarding', 'Discovery', 'Wireframes', 'Design', 'Development', 'Testing', 'Launch', NEW_STAGE])
  expect(after.at(-1)).toMatchObject({ what_happens: 'Check the site a month after launch', finished_when: 'Aftercare notes sent' })
  await expect(stages.getByLabel(`Name, ${NEW_STAGE}`, { exact: true })).toHaveValue(NEW_STAGE)

  // Add a starter task in Testing, due on its third working day.
  const tasks = section(kabir, 'Starter tasks')
  await tasks.getByRole('button', { name: 'Add a task', exact: true }).click()
  const addTask = kabir.getByRole('dialog', { name: 'Add a task' })
  await addTask.getByLabel('Stage', { exact: true }).selectOption({ label: 'Testing' })
  await addTask.getByLabel('Task', { exact: true }).fill(TASK)
  await addTask.getByLabel('Department', { exact: true }).selectOption({ label: 'Development' })
  await addTask.getByLabel('Days', { exact: true }).fill('3')
  await addTask.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(addTask).toBeHidden()
  const testing = (await websiteStages()).find((s) => s.name === 'Testing')!
  const saved = await until(
    () => row<{ stage_id: string; due_rule: string; department: string; first_cycle_only: number }>(
      "SELECT stage_id, due_rule, department, first_cycle_only FROM template_tasks WHERE category = 'website' AND title = ? AND archived_at IS NULL", TASK,
    ),
    (r) => !!r,
    'the new task',
  )
  expect(saved).toEqual({ stage_id: testing.id, due_rule: 'stage:3', department: 'development', first_cycle_only: 0 })
  await expect(tasks.getByLabel(`Days, ${TASK}`, { exact: true })).toHaveValue('3')
  await expect(tasks.getByLabel(`Stage, ${TASK}`, { exact: true })).toHaveValue(testing.id)

  // The Website Workstream of SD-26-009 was made before: its Stage is still "QA".
  const ws = await rows<{ name: string }>(
    `SELECT s.name FROM workstream_stages s JOIN workstreams w ON w.id = s.workstream_id JOIN projects p ON p.id = w.project_id
      WHERE p.code = 'SD-26-009' AND w.category = 'website' ORDER BY s.sort`,
  )
  expect(ws.map((s) => s.name)).toContain('QA')
  expect(ws.map((s) => s.name)).not.toContain('Testing')
  expect(ws.map((s) => s.name)).not.toContain(NEW_STAGE)
})

test('a due day the library does not take is refused, as the library words it', async ({ as }) => {
  const kabir = await as(person('manager', 'Kabir'))
  await kabir.goto('/settings/templates/website', { waitUntil: 'networkidle' })
  const tasks = section(kabir, 'Starter tasks')
  const mine = tasks.getByRole('row').filter({ has: kabir.getByLabel(`Task, ${TASK}`, { exact: true }) })
  await mine.getByLabel(`Days, ${TASK}`, { exact: true }).fill('Next 40')
  await mine.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(mine.getByRole('alert')).toHaveText(BAD_DUE)
  const kept = await row<{ due_rule: string }>("SELECT due_rule FROM template_tasks WHERE category = 'website' AND title = ? AND archived_at IS NULL", TASK)
  expect(kept?.due_rule).toBe('stage:3')

  // The same words in the "Add a task" dialog; nothing is added.
  await tasks.getByRole('button', { name: 'Add a task', exact: true }).click()
  const addTask = kabir.getByRole('dialog', { name: 'Add a task' })
  await addTask.getByLabel('Task', { exact: true }).fill('A task with a wrong day')
  await addTask.getByLabel('Days', { exact: true }).fill('Next 40')
  await addTask.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(addTask.getByRole('alert')).toHaveText(BAD_DUE)
  expect((await row<{ n: number }>("SELECT count(*) AS n FROM template_tasks WHERE title = 'A task with a wrong day'"))!.n).toBe(0)
})

test('a Member is sent to the Dashboard', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/settings/templates', { waitUntil: 'networkidle' })
  await expect(zoya).toHaveURL(/\/dashboard$/)
  await zoya.goto('/settings/templates/website', { waitUntil: 'networkidle' })
  await expect(zoya).toHaveURL(/\/dashboard$/)
})
