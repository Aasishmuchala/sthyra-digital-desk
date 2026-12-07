// The whole journey through the desk, as the people who use it walk it: Meera Pillai (Manager) adds a Client and an
// Enquiry for a Website and a Social Media Retainer, takes it to Proposal sent and marks it Won; the Project page has
// the Templates' Stages and this month's Cycle; she adds a Branding Workstream and gives Zoya Fernandes (Member) a task
// on a Website Deliverable, due today. Zoya starts it and puts the Deliverable in Internal review; Meera sends it to the
// client, marks it Approved and moves Website on. Then the timed jobs: the nightly round makes this month's Cycle of the
// journey's own Retainer (pushed back a month first) and the Cycle switcher shows both; the morning round tells Zoya,
// once. Steps run in order; each looks its rows up by this journey's Client, Project code and names.
// Changes shared demo data: adds the Client "Juniper Ceramics" (Active from the Won), its Enquiry (Won) and the
// Project made from it (SD-26-017 after spec 23's SD-26-016), with Website (Fixed-scope, at its second Stage, "Content
// plan" Approved), Social Media (Retainer, a Cycle for last month and one for this month) and Branding (Fixed-scope);
// Zoya Fernandes becomes a member of that Project and has one more task there (In progress, due today), one
// 'task-assigned' notice and held email, and one more 'digest' notice and held email.
import type { Locator, Page } from '@playwright/test'
import { expect, person, row, rows, test, until, userId, write } from './fixtures'
import { BASE, CRON_SECRET } from './env'

test.describe.configure({ mode: 'serial' })

const CLIENT = 'Juniper Ceramics'
const ENQUIRY = 'Studio website and monthly social'
const TASK = 'Gather the studio copy for the content plan'
const DELIVERABLE = 'Content plan'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** Today in India, as lib/format.ts today() gives it. */
const todayIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
/** 'December' for '2026-12', as components/project/words.ts cycleName gives it. */
const monthWord = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1]
const shiftMonth = (ym: string, by: number) => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
const lastDayOf = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

const main = (page: Page) => page.locator('main')
const section = (page: Page, category: string) => main(page).locator(`#ws-${category}`)
/** The Stage names a strip draws, in order (each item: its number, its name in <b>, and Now or Done). */
const stripNames = (strip: Locator) => strip.locator('li > b').allTextContents()

/** A Template's live Stage names in order (spec 27 edits the Website Template before this spec runs). */
const templateStages = async (category: string) =>
  (await rows<{ name: string }>('SELECT name FROM template_stages WHERE category = ? AND archived_at IS NULL ORDER BY sort, id', category)).map((r) => r.name)

/** This journey's Project code (made by the Won step). */
let code = ''
const workstream = (category: string) =>
  row<{ id: string; kind: string; stage: string | null }>(
    `SELECT w.id, w.kind, s.name AS stage FROM workstreams w JOIN projects p ON p.id = w.project_id
       LEFT JOIN workstream_stages s ON s.id = w.stage_id WHERE p.code = ? AND w.category = ?`,
    code,
    category,
  )
// By Project and name: spec 23's SD-26-016 has a Website Workstream with a Deliverable of the same name.
const deliverable = (name: string) =>
  row<{ id: string; state: string; approved_on: string | null }>(
    `SELECT d.id, d.state, d.approved_on FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id
       JOIN projects p ON p.id = w.project_id WHERE p.code = ? AND w.category = 'website' AND d.name = ?`,
    code,
    name,
  )
const task = () =>
  row<{ id: string; state: string; assignee_id: string | null; deliverable_id: string | null; due_on: string | null }>(
    'SELECT t.id, t.state, t.assignee_id, t.deliverable_id, t.due_on FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = ? AND t.title = ?',
    code,
    TASK,
  )

/** Opens a Deliverable's state control inside `where` and moves it. */
async function move(page: Page, where: Locator, name: string, from: string, to: string) {
  await where.getByRole('button', { name: `Deliverable state of ${name}: ${from}. Change` }).click()
  const dialog = page.getByRole('dialog', { name: `Move ${name}` })
  await dialog.getByRole('button', { name: to, exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('Meera adds a Client and an Enquiry, takes it to Proposal sent and marks it Won; the Project has its Templates', async ({ as }) => {
  test.setTimeout(120_000)
  const meera = await as(person('manager', 'Meera'))
  const meeraId = await userId('Meera Pillai')

  // New client.
  await meera.goto('/clients', { waitUntil: 'networkidle' })
  await main(meera).getByRole('button', { name: 'New client', exact: true }).click()
  const newClient = meera.getByRole('dialog', { name: 'New client' })
  await newClient.getByLabel('Name', { exact: true }).fill(CLIENT)
  await newClient.getByLabel('Sector', { exact: true }).fill('Ceramics')
  await newClient.getByLabel('City', { exact: true }).fill('Jaipur')
  await newClient.getByLabel('Manager', { exact: true }).selectOption({ label: 'Meera Pillai' })
  await newClient.getByRole('button', { name: 'Add client', exact: true }).click()
  await meera.waitForURL((u) => /^\/clients\/[^/]+$/.test(u.pathname))
  await meera.waitForLoadState('networkidle')
  await expect(main(meera).getByRole('heading', { level: 1, name: CLIENT })).toBeVisible()
  const clientId = (await row<{ id: string }>('SELECT id FROM clients WHERE name = ?', CLIENT))!.id

  // New enquiry, from the Client's page: Website and Social Media, with an Expected value.
  await main(meera).getByRole('link', { name: 'New enquiry', exact: true }).click()
  await meera.waitForURL((u) => u.pathname === '/enquiries' && u.searchParams.get('new') === clientId)
  const add = meera.getByRole('dialog', { name: 'New enquiry' })
  await expect(add).toBeVisible()
  await expect(add.getByLabel('Client', { exact: true })).toHaveValue(clientId)
  await add.getByLabel('Title', { exact: true }).fill(ENQUIRY)
  await add.getByLabel('Expected value', { exact: true }).fill('640000')
  const categories = add.getByRole('group', { name: 'Categories' })
  await categories.getByLabel('Website', { exact: true }).check()
  await categories.getByLabel('Social Media', { exact: true }).check()
  await add.getByRole('button', { name: 'Add enquiry', exact: true }).click()
  await expect(add).toBeHidden()
  const enquiry = (await until(
    () => row<{ id: string; stage: string }>('SELECT id, stage FROM enquiries WHERE client_id = ? AND title = ?', clientId, ENQUIRY),
    (e) => !!e,
    'the new Enquiry',
  ))!
  expect(enquiry.stage).toBe('new')
  const stage = () => row<{ stage: string }>('SELECT stage FROM enquiries WHERE id = ?', enquiry.id)

  // Discovery, then Proposal sent.
  await meera.goto(`/enquiries?e=${enquiry.id}`, { waitUntil: 'networkidle' })
  const panel = main(meera).getByRole('region', { name: ENQUIRY, exact: true })
  await expect(panel.locator('dd.num')).toHaveText('₹6,40,000')
  await panel.getByRole('button', { name: 'Move to Discovery' }).click()
  await until(stage, (e) => e?.stage === 'discovery', 'the Enquiry at Discovery')
  await panel.getByRole('button', { name: 'Move to Proposal sent' }).click()
  await until(stage, (e) => e?.stage === 'proposal_sent', 'the Enquiry at Proposal sent')
  await expect(panel.getByRole('button', { name: /^Move to / })).toHaveCount(0)

  // Won: Website Fixed-scope, Social Media a Retainer.
  await panel.getByRole('button', { name: 'Mark as Won' }).click()
  const won = meera.getByRole('dialog', { name: 'Mark as Won' })
  await expect(won).toBeVisible()
  await won.getByRole('group', { name: 'Website', exact: true }).getByLabel('Fixed-scope', { exact: true }).check()
  await won.getByRole('group', { name: 'Social Media', exact: true }).getByLabel('Retainer', { exact: true }).check()
  await won.getByLabel('Manager', { exact: true }).selectOption(meeraId)
  await Promise.all([
    meera.waitForURL((u) => /^\/projects\/SD-\d{2}-\d{3}$/.test(u.pathname), { timeout: 15_000 }),
    won.getByRole('button', { name: 'Create the project' }).click(),
  ])
  await meera.waitForLoadState('networkidle')
  code = new URL(meera.url()).pathname.split('/').pop()!
  await expect(main(meera).getByRole('heading', { level: 1, name: ENQUIRY })).toBeVisible()
  expect(await stage()).toEqual({ stage: 'won' })
  expect(await rows('SELECT w.category, w.kind FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE p.code = ? ORDER BY w.category', code)).toEqual([
    { category: 'social_media', kind: 'retainer' },
    { category: 'website', kind: 'fixed' },
  ])

  // Website has the Website Template's Stages in order, on the screen and in the database; it starts at the first.
  const websiteStages = await templateStages('website')
  expect(websiteStages.length).toBeGreaterThan(1)
  const web = section(meera, 'website')
  await expect(web.getByRole('list', { name: 'Website stages' }).locator('li > b')).toHaveText(websiteStages)
  await expect(web.getByRole('list', { name: 'Website stages' }).locator('[aria-current="step"]')).toContainText(websiteStages[0])
  const ws = (await workstream('website'))!
  expect((await rows<{ name: string }>('SELECT name FROM workstream_stages WHERE workstream_id = ? ORDER BY sort, created_at', ws.id)).map((r) => r.name)).toEqual(websiteStages)
  expect(ws.stage).toBe(websiteStages[0])

  // Social Media: a Cycle for this month at the Template's first Stage, with its "First Cycle only" tasks.
  const thisMonth = todayIndia().slice(0, 7)
  const firstSocialStage = (await templateStages('social_media'))[0]
  const social = (await workstream('social_media'))!
  const cycles = await rows<{ id: string; month: string; stage: string }>(
    'SELECT c.id, c.month, s.name AS stage FROM cycles c JOIN workstream_stages s ON s.id = c.stage_id WHERE c.workstream_id = ?',
    social.id,
  )
  expect(cycles).toEqual([{ id: cycles[0].id, month: thisMonth, stage: firstSocialStage }])
  const firstOnly = (await rows<{ title: string }>("SELECT title FROM template_tasks WHERE category = 'social_media' AND first_cycle_only = 1 AND archived_at IS NULL")).map((r) => r.title)
  expect(firstOnly.length).toBeGreaterThan(0)
  const cycleTasks = (await rows<{ title: string }>('SELECT title FROM tasks WHERE cycle_id = ?', cycles[0].id)).map((r) => r.title)
  for (const title of firstOnly) expect(cycleTasks, title).toContain(title)
  const sm = section(meera, 'social_media')
  await expect(sm.getByRole('heading', { name: `${monthWord(thisMonth)} cycle`, exact: true })).toBeVisible()
  await expect(sm.getByRole('list', { name: `${monthWord(thisMonth)} cycle stages` }).locator('[aria-current="step"]')).toContainText(firstSocialStage)
})

test('Meera adds a Branding Workstream; it has the Branding Template\'s Stages and is offered no more', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  await main(meera).getByRole('button', { name: 'Add workstream', exact: true }).click()
  const dialog = meera.getByRole('dialog', { name: 'Add a workstream' })
  const category = dialog.getByLabel('Category', { exact: true })
  const offered = await category.locator('option').allTextContents()
  expect(offered).toContain('Branding')
  for (const taken of ['Website', 'Social Media']) expect(offered).not.toContain(taken)
  await category.selectOption({ label: 'Branding' })
  await expect(dialog.getByLabel('Kind', { exact: true })).toHaveValue('')
  await dialog.getByRole('button', { name: 'Add workstream', exact: true }).click()
  await expect(dialog).toBeHidden()

  const branding = section(meera, 'branding')
  await expect(branding).toBeVisible()
  await expect(branding.getByRole('list', { name: 'Branding stages' }).locator('li > b')).toHaveText(await templateStages('branding'))
  await expect(branding.getByText('Fixed-scope', { exact: true })).toBeVisible()
  expect(await workstream('branding')).toMatchObject({ kind: 'fixed' })

  await main(meera).getByRole('button', { name: 'Add workstream', exact: true }).click()
  const again = meera.getByRole('dialog', { name: 'Add a workstream' })
  expect(await again.getByLabel('Category', { exact: true }).locator('option').allTextContents()).not.toContain('Branding')
  await again.getByRole('button', { name: 'Close' }).click()
  await expect(again).toBeHidden()
})

test('Meera gives Zoya a task on the Content plan, due today: Zoya joins the Project and is told', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  const zoya = person('member', 'Zoya')
  const zoyaId = await userId('Zoya Fernandes')
  const day = todayIndia()
  const plan = (await deliverable(DELIVERABLE))!
  expect(await row('SELECT 1 AS one FROM project_members m JOIN projects p ON p.id = m.project_id WHERE p.code = ? AND m.user_id = ?', code, zoyaId)).toBeUndefined()

  await meera.goto(`/tasks?new=1&project=${code}`, { waitUntil: 'networkidle' })
  const dialog = meera.getByRole('dialog', { name: 'New task' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Workstream', { exact: true }).selectOption({ label: 'Website' })
  await dialog.getByLabel('Title', { exact: true }).fill(TASK)
  await dialog.getByLabel('Assignee', { exact: true }).selectOption(zoyaId)
  await dialog.getByLabel('Deliverable', { exact: true }).selectOption({ label: DELIVERABLE })
  await dialog.getByLabel('Due date', { exact: true }).fill(day)
  await dialog.getByRole('button', { name: 'Add task', exact: true }).click()

  const made = (await until(task, (t) => !!t, 'the new task'))!
  expect(made).toMatchObject({ state: 'todo', assignee_id: zoyaId, deliverable_id: plan.id, due_on: day })
  await meera.waitForURL((u) => u.searchParams.get('t') === made.id)
  await expect(main(meera).getByRole('region', { name: TASK, exact: true })).toBeVisible()

  expect(await row('SELECT 1 AS one FROM project_members m JOIN projects p ON p.id = m.project_id WHERE p.code = ? AND m.user_id = ?', code, zoyaId)).toEqual({ one: 1 })
  const told = await until(
    () => rows<{ title: string }>("SELECT title FROM notices WHERE user_id = ? AND kind = 'task-assigned' AND href = ?", zoyaId, `/tasks?t=${made.id}`),
    (r) => r.length === 1,
    "Zoya's notice",
  )
  expect(told[0].title).toBe(`New task: ${TASK}`)
  const emails = await until(
    () => rows<{ status: string }>("SELECT status FROM outbox WHERE to_email = ? AND kind = 'task-assigned' AND subject = ?", zoya.email, `New task: ${TASK}`),
    (r) => r.length === 1,
    "Zoya's email",
  )
  expect(emails[0].status).toBe('held')
})

test('Zoya starts her task and puts the Content plan in Internal review', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/tasks', { waitUntil: 'networkidle' })
  const board = main(zoya).getByRole('region', { name: 'Board', exact: true })
  await board.getByLabel(`State of ${TASK}`, { exact: true }).selectOption('in_progress')
  await until(task, (t) => t?.state === 'in_progress', 'her task In progress')
  await expect(board.getByRole('region', { name: 'In progress', exact: true }).getByRole('link', { name: TASK, exact: true })).toBeVisible()

  await zoya.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  const web = section(zoya, 'website')
  await web.getByRole('button', { name: `Deliverable state of ${DELIVERABLE}: Not started. Change` }).click()
  const dialog = zoya.getByRole('dialog', { name: `Move ${DELIVERABLE}` })
  await expect(dialog.getByRole('button', { name: 'With client', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Internal review', exact: true }).click()
  await expect(dialog).toBeHidden()
  await until(() => deliverable(DELIVERABLE), (d) => d?.state === 'internal_review', 'the Content plan in Internal review')
  // Sending it to the client is not hers.
  await expect(web.getByRole('button', { name: `Deliverable state of ${DELIVERABLE}: Internal review. Change` })).toBeVisible()
  await web.getByRole('button', { name: `Deliverable state of ${DELIVERABLE}: Internal review. Change` }).click()
  await expect(zoya.getByRole('dialog', { name: `Move ${DELIVERABLE}` }).getByRole('button', { name: 'With client', exact: true })).toHaveCount(0)
  await zoya.getByRole('dialog', { name: `Move ${DELIVERABLE}` }).getByRole('button', { name: 'Cancel' }).click()
})

test('Meera sends the Content plan to the client, marks it Approved in gold, and moves Website on', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  const web = section(meera, 'website')
  await move(meera, web, DELIVERABLE, 'Internal review', 'With client')
  await until(() => deliverable(DELIVERABLE), (d) => d?.state === 'with_client', 'the Content plan With client')
  await move(meera, web, DELIVERABLE, 'With client', 'Approved')
  const approved = await until(() => deliverable(DELIVERABLE), (d) => d?.state === 'approved', 'the Content plan Approved')
  expect(approved!.approved_on).toBe(todayIndia())
  const planRow = web.getByRole('row').filter({ hasText: DELIVERABLE })
  await expect(planRow.locator('.chip.gold')).toHaveText('Approved')

  const stages = await templateStages('website')
  await web.getByRole('button', { name: 'Move to next stage' }).click()
  await expect(web.getByRole('list', { name: 'Website stages' }).locator('[aria-current="step"]')).toContainText(stages[1])
  await until(() => workstream('website'), (w) => w?.stage === stages[1], `Website at ${stages[1]}`)
})

test('the nightly round makes this month\'s Cycle of the journey\'s Retainer; the morning round tells Zoya once', async ({ playwright }) => {
  const api = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { Origin: BASE, 'x-desk-cron': CRON_SECRET } })
  try {
    const thisMonth = todayIndia().slice(0, 7)
    const lastMonth = shiftMonth(thisMonth, -1)
    const social = (await workstream('social_media'))!
    const only = await rows<{ id: string; month: string }>('SELECT id, month FROM cycles WHERE workstream_id = ?', social.id)
    expect(only).toHaveLength(1)
    // No screen moves a Cycle to another month: the Retainer is made to have started last month, so the nightly round
    // has this month's Cycle to make. It is the journey's own Retainer, so no seeded Project's figures change.
    expect(await write('UPDATE cycles SET month = ?, starts_on = ?, ends_on = ? WHERE id = ?', lastMonth, `${lastMonth}-01`, lastDayOf(lastMonth), only[0].id)).toBe(1)
    const repeating = (await rows<{ title: string }>(
      'SELECT title FROM tasks WHERE cycle_id = ? AND parent_id IS NULL AND recurring = 1 AND archived_at IS NULL',
      only[0].id,
    )).map((r) => r.title)
    expect(repeating.length).toBeGreaterThan(0)

    const nightly = await api.post('/api/health/nightly')
    expect(nightly.status()).toBe(200)
    const night = (await nightly.json()) as { ok: boolean; results: { cycles: { made: number } } }
    expect(night.ok).toBe(true)
    expect(night.results.cycles.made).toBeGreaterThanOrEqual(1)
    const made = await row<{ id: string }>('SELECT id FROM cycles WHERE workstream_id = ? AND month = ?', social.id, thisMonth)
    expect(made, "this month's Cycle").toBeDefined()
    const copied = (await rows<{ title: string; recurring: number }>('SELECT title, recurring FROM tasks WHERE cycle_id = ? AND parent_id IS NULL', made!.id))
    expect(copied.map((t) => t.title).sort()).toEqual([...repeating].sort())
    expect(copied.every((t) => t.recurring === 1)).toBe(true)

    // The morning round: spec 11 has told everyone with work due already today; Zoya's task due today is new.
    const zoyaId = await userId('Zoya Fernandes')
    const digests = () => rows<{ body: string }>("SELECT body FROM notices WHERE user_id = ? AND kind = 'digest' ORDER BY at", zoyaId)
    const before = (await digests()).length
    const morning = await api.post('/api/health/morning')
    expect(morning.status()).toBe(200)
    const first = (await morning.json()) as { ok: boolean; results: { digest: { sent: number } } }
    expect(first.ok).toBe(true)
    expect(first.results.digest.sent).toBeGreaterThanOrEqual(1)
    const after = await digests()
    expect(after).toHaveLength(before + 1)
    expect(after[after.length - 1].body).toContain(TASK)
    const again = await api.post('/api/health/morning')
    expect(await again.json()).toEqual({ ok: true, results: { digest: { sent: 0 } } })
    expect(await digests()).toHaveLength(before + 1)
  } finally {
    await api.dispose()
  }
})

test('the Cycle switcher shows last month\'s Cycle as history and leads back to the current one', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  const thisMonth = todayIndia().slice(0, 7)
  const lastMonth = shiftMonth(thisMonth, -1)
  const [now, before] = [monthWord(thisMonth), monthWord(lastMonth)]
  const social = (await workstream('social_media'))!
  const earlier = (await row<{ id: string }>('SELECT id FROM cycles WHERE workstream_id = ? AND month = ?', social.id, lastMonth))!
  const earlierDeliverables = (await rows<{ name: string }>('SELECT name FROM deliverables WHERE cycle_id = ? AND archived_at IS NULL', earlier.id)).map((r) => r.name)
  expect(earlierDeliverables.length).toBeGreaterThan(0)

  await meera.goto(`/projects/${code}`, { waitUntil: 'networkidle' })
  const sm = section(meera, 'social_media')
  await expect(sm.getByRole('heading', { name: `${now} cycle`, exact: true })).toBeVisible()
  await expect(sm.getByRole('button', { name: 'Move to next stage' })).toBeVisible()
  await sm.getByRole('link', { name: `${before} cycle`, exact: true }).click()
  await meera.waitForURL((u) => u.searchParams.get('cycle') === lastMonth && u.hash === '#ws-social_media')
  await meera.waitForLoadState('networkidle')

  await expect(sm.getByRole('heading', { name: `${before} cycle`, exact: true })).toBeVisible()
  const table = sm.getByRole('table', { name: `Social Media deliverables, ${before} cycle` })
  for (const name of earlierDeliverables) await expect(table.getByRole('row').filter({ hasText: name }).first(), name).toBeVisible()
  // An earlier Cycle is history.
  await expect(sm.getByRole('button', { name: 'Move to next stage' })).toHaveCount(0)
  await expect(sm.getByRole('button', { name: 'Add deliverable' })).toHaveCount(0)
  const back = sm.getByRole('link', { name: `${now} cycle`, exact: true })
  await expect(back.locator('xpath=..')).toContainText(`${now} cycle · the current one`)
  await back.click()
  await meera.waitForURL((u) => !u.searchParams.has('cycle'))
  await meera.waitForLoadState('networkidle')
  await expect(sm.getByRole('heading', { name: `${now} cycle`, exact: true })).toBeVisible()
})
