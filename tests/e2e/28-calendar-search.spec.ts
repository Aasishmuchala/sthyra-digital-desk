// The Calendar and search screens (app/calendar, app/search): a month with its Milestones, tasks and Deliverables,
// "Next" and "Previous", the Project select, today's cell, no control that changes anything, a Member's calendar
// limited to their Projects; search as the Admin (Clients, Projects) and as a Member (Projects only), and the two
// short messages. Read-only: changes nothing. The seed's dates move with the real day, so every month is read from
// the database rows themselves.
import { expect, person, row, rows, test } from './fixtures'

/** 'YYYY-MM' of a seeded row's day. */
const monthOf = (day: string) => day.slice(0, 7)
const shift = (ym: string, by: number) => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

test('the Admin finds a Milestone and a task on the month they fall in', async ({ as }) => {
  const milestone = (await row<{ due_on: string }>("SELECT due_on FROM milestones WHERE name = 'Identity sign-off'"))!
  const task = (await row<{ id: string; due_on: string }>("SELECT id, due_on FROM tasks WHERE title = 'Schedule week 2 posts'"))!
  const page = await as(person('admin'))
  const main = page.getByRole('main')

  await page.goto(`/calendar?m=${monthOf(milestone.due_on)}`, { waitUntil: 'networkidle' })
  const found = main.getByRole('link', { name: 'Identity sign-off', exact: true })
  await expect(found).toBeVisible()
  await expect(found).toHaveAttribute('href', /^\/projects\/SD-26-011/)

  await page.goto(`/calendar?m=${monthOf(task.due_on)}`, { waitUntil: 'networkidle' })
  const link = main.getByRole('link', { name: 'Schedule week 2 posts', exact: true })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', `/tasks?t=${task.id}`)
})

test('"Next" and "Previous" change the month in the address and keep the Project', async ({ as }) => {
  const task = (await row<{ due_on: string }>("SELECT due_on FROM tasks WHERE title = 'Schedule week 2 posts'"))!
  const ym = monthOf(task.due_on)
  const page = await as(person('admin'))
  const main = page.getByRole('main')

  await page.goto(`/calendar?m=${ym}`, { waitUntil: 'networkidle' })
  await main.getByRole('link', { name: 'Next', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/calendar\\?m=${shift(ym, 1)}$`))
  await main.getByRole('link', { name: 'Previous', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/calendar\\?m=${ym}$`))

  await page.goto(`/calendar?m=${ym}&project=SD-26-011`, { waitUntil: 'networkidle' })
  await expect(main.getByLabel('Project', { exact: true })).toHaveValue('SD-26-011')
  await main.getByRole('link', { name: 'Next', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`m=${shift(ym, 1)}&project=SD-26-011$`))
})

test('the Project select narrows the month to one Project', async ({ as }) => {
  const milestone = (await row<{ due_on: string }>("SELECT due_on FROM milestones WHERE name = 'Identity sign-off'"))!
  const task = (await row<{ id: string }>("SELECT id FROM tasks WHERE title = 'Schedule week 2 posts'"))!
  const page = await as(person('admin'))
  const main = page.getByRole('main')

  await page.goto(`/calendar?m=${monthOf(milestone.due_on)}`, { waitUntil: 'networkidle' })
  await main.getByLabel('Project', { exact: true }).selectOption('SD-26-011')
  await main.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`m=${monthOf(milestone.due_on)}&project=SD-26-011$`))
  await expect(main.getByRole('link', { name: 'Identity sign-off', exact: true })).toBeVisible()
  // The task belongs to SD-26-012, so this view has no link to it.
  await expect(main.locator(`a[href="/tasks?t=${task.id}"]`)).toHaveCount(0)
})

test("today's cell is marked, and a malformed month falls back to this month", async ({ as }) => {
  const page = await as(person('admin'))
  const main = page.getByRole('main')
  await page.goto('/calendar', { waitUntil: 'networkidle' })
  await expect(main.locator('[aria-current="date"]')).toHaveCount(1)
  await page.goto('/calendar?m=nonsense', { waitUntil: 'networkidle' })
  await expect(main.locator('[aria-current="date"]')).toHaveCount(1)
})

test('the calendar changes nothing: no post form, no button that is not a navigation control', async ({ as }) => {
  const page = await as(person('admin'))
  const main = page.getByRole('main')
  await page.goto('/calendar', { waitUntil: 'networkidle' })
  await expect(main.locator('form[method="post" i]')).toHaveCount(0)
  const buttons = main.getByRole('button')
  for (let i = 0; i < (await buttons.count()); i++) {
    const b = buttons.nth(i)
    expect(await b.getAttribute('type'), 'a submit button').toBe('submit')
    expect(await b.evaluate((el) => (el.closest('form')?.getAttribute('method') ?? '').toLowerCase()), 'in a GET form').toBe('get')
  }
})

test("a Member's calendar has nothing from a Project they are not on", async ({ as }) => {
  const hidden = await rows<{ id: string; due_on: string }>(
    "SELECT t.id, t.due_on FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = 'SD-26-009' AND t.parent_id IS NULL AND t.archived_at IS NULL AND t.due_on IS NOT NULL ORDER BY t.due_on",
  )
  expect(hidden.length, 'the seed has dated tasks on SD-26-009').toBeGreaterThan(0)
  const ym = monthOf(hidden[0].due_on)

  const admin = await as(person('admin'))
  await admin.goto(`/calendar?m=${ym}`, { waitUntil: 'networkidle' })
  await expect(admin.getByRole('main').locator(`a[href="/tasks?t=${hidden[0].id}"]`)).toHaveCount(1)

  const zoya = await as(person('member', 'Zoya'))
  const main = zoya.getByRole('main')
  await zoya.goto(`/calendar?m=${ym}`, { waitUntil: 'networkidle' })
  await expect(main.locator(`a[href="/tasks?t=${hidden[0].id}"]`)).toHaveCount(0)
  await expect(main.locator('a[href^="/projects/SD-26-009"]')).toHaveCount(0)
  await expect(main.locator('select[name="project"] option[value="SD-26-009"]')).toHaveCount(0)
  await zoya.goto(`/calendar?m=${ym}&project=SD-26-009`, { waitUntil: 'networkidle' })
  await expect(main.locator(`a[href="/tasks?t=${hidden[0].id}"]`)).toHaveCount(0)
})

test('search as the Admin: a Client and a Project, from the form', async ({ as }) => {
  const page = await as(person('admin'))
  const main = page.getByRole('main')
  await page.goto('/search', { waitUntil: 'networkidle' })
  await expect(main.getByText('Type at least two letters.')).toBeVisible()
  await main.getByLabel('Search for', { exact: true }).fill('Aranya')
  await main.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page).toHaveURL(/\/search\?q=Aranya$/)
  await expect(main.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
  await expect(main.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Aranya Living', exact: true })).toHaveAttribute('href', /^\/clients\//)
  await expect(main.getByRole('link', { name: 'Brand and launch', exact: true })).toHaveAttribute('href', '/projects/SD-26-011')
})

test('search as a Member: Projects, and no Clients group', async ({ as }) => {
  const page = await as(person('member', 'Zoya'))
  const main = page.getByRole('main')
  await page.goto('/search?q=Aranya', { waitUntil: 'networkidle' })
  await expect(main.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Brand and launch', exact: true })).toHaveAttribute('href', '/projects/SD-26-011')
  await expect(main.getByRole('heading', { name: 'Clients', exact: true })).toHaveCount(0)
})

test('search words: under two letters, and nothing found', async ({ as }) => {
  const page = await as(person('admin'))
  const main = page.getByRole('main')
  await page.goto('/search?q=a', { waitUntil: 'networkidle' })
  await expect(main.getByText('Type at least two letters.')).toBeVisible()
  await expect(main.getByRole('heading', { level: 2 })).toHaveCount(0)
  await page.goto('/search?q=zzqxjv', { waitUntil: 'networkidle' })
  await expect(main.getByText('Nothing found for "zzqxjv".')).toBeVisible()
})
