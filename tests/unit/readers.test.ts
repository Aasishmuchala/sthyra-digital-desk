// The four readers (dashboard, calendar, search, activity) on the test world plus a few rows: what each Level sees,
// and that nothing from a Project the Member is not on, an archived row, or an unassigned subtask ever shows.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'
import type { World } from './helpers/world'

// The readers import lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_ureaders')
const { dashboardFor } = await import('@/lib/dashboard')
const { calendarMonth } = await import('@/lib/calendar')
const { search } = await import('@/lib/search')
const { recentActivity } = await import('@/lib/activity')
const { setAgreedValue } = await import('@/lib/money')
const { listProjects } = await import('@/lib/projects')
const { newId, run } = await import('@/lib/db')
const { makeWorld } = await import('./helpers/world')

const ON = '2026-12-07'
const AT = '2026-11-02T04:30:00.000Z'
let w: World
let ghostId: string
let activityIds: Record<string, string>

async function task(project: string, workstream: string, title: string, extra: Record<string, string | number | null> = {}): Promise<string> {
  return put('tasks', { id: newId(), project_id: project, workstream_id: workstream, title, created_by: w.manager.id, created_at: AT, ...extra })
}

beforeAll(async () => {
  w = await makeWorld()
  const { A, B } = w

  // Tasks on Project A.
  await task(A.id, A.workstream, 'Today A', { assignee_id: w.memberA.id, due_on: ON })
  await task(A.id, A.workstream, 'Unassigned sub', { parent_id: A.task, due_on: ON })
  await task(A.id, A.workstream, 'Assigned sub', { parent_id: A.task, assignee_id: w.memberA.id, due_on: '2026-12-08' })
  await task(A.id, A.workstream, 'Archived thing', { assignee_id: w.memberA.id, due_on: ON, archived_at: AT })
  await task(A.id, A.workstream, 'Manager chore', { assignee_id: w.manager.id, due_on: ON })
  await task(A.id, A.workstream, 'Unassigned top', { due_on: '2026-12-09' })
  await task(A.id, A.workstream, '100% sure', { assignee_id: w.memberA.id, due_on: '2026-12-30' })
  await task(A.id, A.workstream, 'About 1000 things', { assignee_id: w.memberA.id, due_on: '2026-12-30' })
  // Project B.
  await task(B.id, B.workstream, 'B today', { assignee_id: w.memberB.id, due_on: ON })
  // March 2027.
  await task(A.id, A.workstream, 'March A', { assignee_id: w.memberA.id, due_on: '2027-03-10' })
  await task(B.id, B.workstream, 'March B', { assignee_id: w.memberB.id, due_on: '2027-03-11' })
  await task(A.id, A.workstream, 'March unassigned sub', { parent_id: A.task, due_on: '2027-03-12' })
  await task(A.id, A.workstream, 'March archived', { assignee_id: w.memberA.id, due_on: '2027-03-13', archived_at: AT })

  // Deliverables and Milestones.
  await run("UPDATE deliverables SET state = 'with_client', due_on = '2026-12-01' WHERE id = ?", A.deliverable)
  await run("UPDATE deliverables SET state = 'internal_review' WHERE id = ?", B.deliverable)
  await put('deliverables', { id: newId(), workstream_id: A.workstream, name: 'Archived deliverable', state: 'with_client', archived_at: AT, created_at: AT })
  await put('deliverables', { id: newId(), workstream_id: A.workstream, name: 'March deliverable', due_on: '2027-03-20', created_at: AT })
  await put('deliverables', { id: newId(), workstream_id: A.workstream, name: 'March archived deliverable', due_on: '2027-03-21', archived_at: AT, created_at: AT })
  await run("UPDATE milestones SET due_on = '2026-12-10' WHERE id = ?", A.milestone)
  await run("UPDATE milestones SET due_on = '2026-12-05' WHERE id = ?", B.milestone)
  await put('milestones', { id: newId(), workstream_id: A.workstream, name: 'Archived milestone', due_on: '2026-12-09', archived_at: AT, created_at: AT })
  await put('milestones', { id: newId(), workstream_id: A.workstream, name: 'Far milestone', due_on: '2027-03-15', created_at: AT })
  // A running Retainer on B, with its December Cycle.
  const retainer = await put('workstreams', { id: newId(), project_id: B.id, category: 'social_media', kind: 'retainer', retainer_status: 'running', created_at: AT })
  await put('cycles', { id: newId(), workstream_id: retainer, month: '2026-12', starts_on: '2026-12-01', ends_on: '2026-12-31', made_by: 'job', created_at: AT })

  // An archived Project that memberA is on, with a task and an activity row.
  const e = await put('enquiries', { id: newId(), client_id: w.client, title: 'Old job', stage: 'won', received_on: '2026-09-01', created_by: w.manager.id, created_at: AT })
  ghostId = await put('projects', { id: newId(), client_id: w.client, enquiry_id: e, code: 'SD-26-003', name: 'Ghost project', status: 'active', created_by: w.manager.id, created_at: AT, archived_at: AT })
  await put('project_members', { project_id: ghostId, user_id: w.memberA.id, added_by: w.manager.id, added_at: AT })
  const ghostWs = await put('workstreams', { id: newId(), project_id: ghostId, category: 'campaigns', kind: 'fixed', created_at: AT })
  await task(ghostId, ghostWs, 'Ghost task', { assignee_id: w.memberA.id, due_on: ON })
  await task(ghostId, ghostWs, 'Ghost March', { assignee_id: w.memberA.id, due_on: '2027-03-10' })

  // A second Client whose only Project is Completed and new.
  const fresh = await put('clients', { id: newId(), name: 'Fresh Co', created_by: w.manager.id, created_at: AT })
  const fe = await put('enquiries', { id: newId(), client_id: fresh, title: 'Fresh job', stage: 'won', received_on: '2026-11-25', created_by: w.manager.id, created_at: AT })
  await put('projects', {
    id: newId(), client_id: fresh, enquiry_id: fe, code: 'SD-26-004', name: 'Fresh project', status: 'completed',
    status_changed_on: '2026-12-01', created_by: w.manager.id, created_at: '2026-12-01T05:00:00.000Z',
  })

  // Activity rows.
  const row = (key: string, at: string, kind: string, projectId: string | null) =>
    put('activity', { id: newId(), at, what: `Row ${key}`, kind, project_id: projectId, user_name: 'Someone' }).then((id) => (activityIds[key] = id))
  activityIds = {}
  await row('stageA', '2026-12-01T10:00:00.000Z', 'stage', A.id)
  await row('stageB', '2026-12-02T10:00:00.000Z', 'stage', B.id)
  await row('otherA', '2026-12-03T10:00:00.000Z', 'other', A.id)
  await row('otherNone', '2026-12-03T11:00:00.000Z', 'other', null)
  await row('datesGhost', '2026-12-04T10:00:00.000Z', 'dates', ghostId)
  await row('valueGhost', '2026-12-04T09:00:00.000Z', 'value', ghostId)
  await row('otherGhost', '2026-12-04T08:00:00.000Z', 'other', ghostId)
  await row('statusNone', '2026-12-04T11:00:00.000Z', 'status', null)
  await setAgreedValue(w.manager, A.id, 5000000)
})
afterAll(async () => {
  await temp.done()
})

const titles = (list: { title: string }[]) => list.map((t) => t.title).sort()

describe('dashboardFor', () => {
  it('a Member sees only their own Project and tasks, and no Enquiries, new Clients or workload', async () => {
    const d = await dashboardFor(w.memberA, ON)
    expect(d.enquiries).toBeNull()
    expect(d.newClients).toBeNull()
    expect(d.workload).toBeNull()
    expect(d.projects).toEqual({ active: 1, upcoming: 0, completed: 0, delayed: 0 })
    expect(titles(d.tasks.dueToday)).toEqual(['Today A'])
    expect(titles(d.tasks.overdue)).toEqual(['Gather references for Kaveri Heights identity'])
    expect(titles(d.tasks.upcoming)).toEqual(['Assigned sub'])
    expect(d.tasks.dueToday[0]).toMatchObject({ project_code: 'SD-26-001', project_name: 'Kaveri Heights identity', priority: 'normal', assignee_name: 'Arjun Member' })
    expect(d.deliverables.withClient.map((x) => x.name)).toEqual(['Kaveri Heights identity: first options'])
    expect(d.deliverables.internalReview).toEqual([])
    expect(d.milestones.map((m) => m.name)).toEqual(['Handover signed off'])
    expect(d.attention).toMatchObject({ delayedWorkstreams: 0, blockedWorkstreams: 0, delayedDeliverables: 1, outOfScope: 0 })
    expect(d.attention.rows.map((r) => r.kind)).toEqual(['deliverable_delayed'])
    expect(d.nextCycle).toBeNull()
  })

  it('a Manager counts both Projects, every task with the assignee, and the Manager-only panels', async () => {
    const d = await dashboardFor(w.manager, ON)
    expect(d.projects).toEqual({ active: 2, upcoming: 0, completed: 1, delayed: 1 })
    expect(titles(d.tasks.dueToday)).toEqual(['B today', 'Manager chore', 'Today A'])
    expect(d.tasks.dueToday.find((t) => t.title === 'Manager chore')?.assignee_name).toBe('Meera Manager')
    expect(titles(d.tasks.upcoming)).toEqual(['Assigned sub', 'Unassigned top'])
    expect(d.tasks.upcoming.find((t) => t.title === 'Unassigned top')?.assignee_name).toBeNull()
    expect(d.tasks.overdue.length).toBe(2)
    expect(d.deliverables.withClient.map((x) => x.project_code)).toEqual(['SD-26-001'])
    expect(d.deliverables.internalReview.map((x) => x.project_code)).toEqual(['SD-26-002'])
    expect(d.milestones.map((m) => [m.name, m.delayed])).toEqual([['Handover signed off', true], ['Handover signed off', false]])
    expect(d.milestones.map((m) => m.project_code)).toEqual(['SD-26-002', 'SD-26-001'])
    expect(d.attention).toMatchObject({ delayedWorkstreams: 1, delayedDeliverables: 1 })
    expect(d.enquiries?.open.map((e) => e.title)).toEqual(['Launch campaign for Kaveri Gardens'])
    expect(d.newClients?.map((c) => c.name)).toEqual(['Fresh Co'])
    const arjun = d.workload?.find((p) => p.name === 'Arjun Member')
    expect(arjun).toEqual({ user_id: w.memberA.id, name: 'Arjun Member', open: 6, overdue: 1, departments: [], job: null })
  })

  it('an unassigned subtask, an archived task and an archived Project are in no count or list', async () => {
    for (const viewer of [w.memberA, w.manager, w.admin]) {
      const d = await dashboardFor(viewer, ON)
      const all = [...d.tasks.dueToday, ...d.tasks.overdue, ...d.tasks.upcoming].map((t) => t.title)
      expect(all).not.toContain('Unassigned sub')
      expect(all).not.toContain('Archived thing')
      expect(all).not.toContain('Ghost task')
      expect(d.deliverables.withClient.map((x) => x.name)).not.toContain('Archived deliverable')
      expect(d.milestones.map((m) => m.name)).not.toContain('Archived milestone')
    }
    const arjun = (await dashboardFor(w.admin, ON)).workload?.find((p) => p.user_id === w.memberA.id)
    expect(arjun?.open).toBe(6)
  })

  it('names the next Cycle when a running Retainer in scope waits for it and the job makes it within 14 days', async () => {
    expect((await dashboardFor(w.manager, '2026-12-20')).nextCycle).toEqual({ made_on: '2026-12-27', month: '2027-01', retainers: 1 })
    expect((await dashboardFor(w.manager, '2026-12-13')).nextCycle).toEqual({ made_on: '2026-12-27', month: '2027-01', retainers: 1 })
    expect((await dashboardFor(w.manager, '2026-12-12')).nextCycle).toBeNull()
    expect((await dashboardFor(w.manager, '2026-12-28')).nextCycle).toBeNull()
    expect((await dashboardFor(w.manager, ON)).nextCycle).toBeNull()
    expect((await dashboardFor(w.memberA, '2026-12-20')).nextCycle).toBeNull()
  })

  it('a Member on no Project, and the Client Level, get an empty dashboard', async () => {
    for (const viewer of [w.outsider, w.clientLevel]) {
      const d = await dashboardFor(viewer, ON)
      expect(d.projects).toEqual({ active: 0, upcoming: 0, completed: 0, delayed: 0 })
      expect(d.tasks).toEqual({ dueToday: [], overdue: [], upcoming: [] })
      expect(d.deliverables).toEqual({ internalReview: [], withClient: [] })
      expect(d.milestones).toEqual([])
      expect(d.activity).toEqual([])
    }
  })
})

describe('calendarMonth', () => {
  it('has one entry per day, and a Member sees nothing from a Project they are not on', async () => {
    const cal = await calendarMonth(w.memberA, '2027-03', {}, ON)
    expect(cal.month).toBe('2027-03')
    expect(cal.days.length).toBe(31)
    expect(cal.days[0].date).toBe('2027-03-01')
    expect(cal.days[30].date).toBe('2027-03-31')
    const items = cal.days.flatMap((d) => d.items)
    expect(items.map((i) => i.title).sort()).toEqual(['Far milestone', 'March A', 'March deliverable'])
    expect(items.every((i) => i.project_code === 'SD-26-001')).toBe(true)
  })

  it('links each kind to its screen and leaves out archived rows, unassigned subtasks and archived Projects', async () => {
    const cal = await calendarMonth(w.manager, '2027-03', {}, ON)
    const items = cal.days.flatMap((d) => d.items)
    const byTitle = (t: string) => items.find((i) => i.title === t)
    expect(byTitle('March A')).toMatchObject({ kind: 'task', href: expect.stringMatching(/^\/tasks\?t=/), done: false, delayed: false })
    // A Milestone and a Deliverable land on their Workstream's section of the Project page.
    expect(byTitle('Far milestone')).toMatchObject({ kind: 'milestone', href: '/projects/SD-26-001#ws-branding' })
    expect(byTitle('March deliverable')).toMatchObject({ kind: 'deliverable', href: expect.stringMatching(/^\/projects\/SD-26-001\?d=[^#]+#ws-branding$/) })
    expect(byTitle('March B')).toBeDefined()
    for (const hidden of ['March unassigned sub', 'March archived', 'March archived deliverable', 'Ghost March']) expect(byTitle(hidden)).toBeUndefined()
    expect(cal.days.find((d) => d.date === '2027-03-10')?.items.map((i) => i.title)).toEqual(['March A'])
  })

  it('filters by Project code, marks late and done items, and falls back to the current month', async () => {
    const one = await calendarMonth(w.manager, '2027-03', { projectCode: 'SD-26-002' }, ON)
    expect(one.days.flatMap((d) => d.items.map((i) => i.title))).toEqual(['March B'])
    const dec = await calendarMonth(w.manager, '2026-12', {}, ON)
    expect(dec.days.length).toBe(31)
    const late = dec.days.flatMap((d) => d.items).find((i) => i.kind === 'deliverable')
    expect(late).toMatchObject({ delayed: true, done: false })
    for (const bad of ['', 'March', '2027-13', '2027-3']) {
      const cal = await calendarMonth(w.manager, bad, {}, ON)
      expect(cal.month).toBe('2026-12')
      expect(cal.days.length).toBe(31)
    }
    expect((await calendarMonth(w.manager, '2027-02', {}, ON)).days.length).toBe(28)
  })

  it('shows the Client Level and a Member on no Project an empty month', async () => {
    for (const viewer of [w.outsider, w.clientLevel]) {
      expect((await calendarMonth(viewer, '2027-03', {}, ON)).days.every((d) => d.items.length === 0)).toBe(true)
    }
  })
})

describe('search', () => {
  it('finds a Project by code for a Member, and a Client only for Manager and Admin', async () => {
    const mine = await search(w.memberA, 'SD-26')
    expect(mine.projects.map((p) => p.href)).toEqual(['/projects/SD-26-001'])
    expect(mine.projects[0]).toMatchObject({ id: w.A.id, title: 'Kaveri Heights identity' })
    expect((await search(w.memberA, 'Kaveri Estates')).clients).toEqual([])
    const m = await search(w.manager, 'Kaveri Estates')
    expect(m.clients.map((c) => c.title)).toEqual(['Kaveri Estates'])
    expect(m.clients[0].href).toBe(`/clients/${w.client}`)
    expect((await search(w.admin, 'kaveri est')).clients.length).toBe(1)
  })

  it('answers nothing for a query under two characters', async () => {
    expect(await search(w.manager, 'a')).toEqual({ clients: [], projects: [], tasks: [] })
    expect(await search(w.manager, '  a ')).toEqual({ clients: [], projects: [], tasks: [] })
    expect(await search(w.manager, '')).toEqual({ clients: [], projects: [], tasks: [] })
  })

  it('takes % and _ literally', async () => {
    const hit = await search(w.manager, '100%')
    expect(hit.tasks.map((t) => t.title)).toEqual(['100% sure'])
    expect((await search(w.manager, '%%')).tasks).toEqual([])
    expect((await search(w.manager, '__')).tasks).toEqual([])
    expect((await search(w.manager, 'Today_A')).tasks).toEqual([])
  })

  it('finds tasks only on the viewer\'s Projects, never an unassigned subtask, archived task or archived Project', async () => {
    expect((await search(w.memberA, 'March')).tasks.map((t) => t.title)).toEqual(['March A'])
    expect((await search(w.manager, 'March')).tasks.map((t) => t.title).sort()).toEqual(['March A', 'March B'])
    for (const viewer of [w.memberA, w.manager, w.admin]) {
      expect((await search(viewer, 'Unassigned sub')).tasks).toEqual([])
      expect((await search(viewer, 'Archived thing')).tasks).toEqual([])
      expect((await search(viewer, 'Ghost')).tasks).toEqual([])
      expect((await search(viewer, 'Ghost')).projects).toEqual([])
    }
    const hit = (await search(w.memberA, 'Assigned sub')).tasks[0]
    expect(hit).toMatchObject({ title: 'Assigned sub', sub: 'SD-26-001 · Kaveri Heights identity', href: expect.stringMatching(/^\/tasks\?t=/) })
  })

  it('answers nothing to the Client Level and caps each list at 20', async () => {
    expect(await search(w.clientLevel, 'Kaveri')).toEqual({ clients: [], projects: [], tasks: [] })
    for (let i = 0; i < 25; i++) await task(w.B.id, w.B.workstream, `Bulk item ${i}`, { assignee_id: w.memberB.id })
    expect((await search(w.manager, 'Bulk item')).tasks.length).toBe(20)
    expect((await search(w.memberA, 'Bulk item')).tasks.length).toBe(0)
  })
})

describe('recentActivity', () => {
  const whats = (rows: { what: string }[]) => rows.map((r) => r.what)

  it('a Member sees stage, status, deliverable state, assignment and dates rows on their own live Projects only', async () => {
    const rows = await recentActivity(w.memberA, {})
    expect(whats(rows)).toEqual(['Row stageA'])
    expect(rows[0]).toMatchObject({ kind: 'stage', project_code: 'SD-26-001', project_id: w.A.id })
    expect(rows.some((r) => r.kind === 'value' || r.kind === 'other')).toBe(false)
    expect(await recentActivity(w.memberA, { kind: 'value' })).toEqual([])
    expect(await recentActivity(w.memberA, { projectId: w.B.id })).toEqual([])
    expect(await recentActivity(w.outsider, {})).toEqual([])
    expect(await recentActivity(w.clientLevel, {})).toEqual([])
  })

  it('a Manager sees the audited kinds including value, never other, and nothing on an archived Project', async () => {
    const rows = await recentActivity(w.manager, {})
    expect(rows.some((r) => r.kind === 'value')).toBe(true)
    expect(rows.some((r) => r.kind === 'other')).toBe(false)
    expect(whats(rows)).toContain('Row stageB')
    expect(whats(rows)).toContain('Row statusNone')
    expect(whats(rows)).not.toContain('Row datesGhost')
    expect(rows.map((r) => r.at)).toEqual([...rows.map((r) => r.at)].sort().reverse())
    expect((await recentActivity(w.manager, { kind: 'value' })).length).toBe(1)
  })

  it('an Admin sees every row, and the dashboard shows six at most', async () => {
    const rows = await recentActivity(w.admin, {})
    expect(whats(rows)).toEqual(expect.arrayContaining(['Row otherA', 'Row otherNone', 'Row datesGhost']))
    expect((await recentActivity(w.admin, { limit: 2 })).length).toBe(2)
    expect((await recentActivity(w.admin, { projectId: w.A.id })).every((r) => r.project_id === w.A.id)).toBe(true)
    expect((await dashboardFor(w.admin, ON)).activity.length).toBeLessThanOrEqual(6)
  })

  it("asked for one Project by its id, an archived Project's rows go to whoever may see it; no feed shows them", async () => {
    // The Project's own page still opens once it is archived, and its "Recent activity" asks by projectId.
    expect(whats(await recentActivity(w.admin, { projectId: ghostId }))).toEqual(['Row datesGhost', 'Row valueGhost', 'Row otherGhost'])
    expect(whats(await recentActivity(w.manager, { projectId: ghostId }))).toEqual(['Row datesGhost', 'Row valueGhost'])
    expect(whats(await recentActivity(w.memberA, { projectId: ghostId }))).toEqual(['Row datesGhost'])
    // Nobody else: memberB is not on it, and the Levels with no Projects see nothing.
    for (const viewer of [w.memberB, w.outsider, w.clientLevel, w.inactive]) expect(await recentActivity(viewer, { projectId: ghostId })).toEqual([])
    // The kind filter still holds on it.
    expect(await recentActivity(w.memberA, { projectId: ghostId, kind: 'value' })).toEqual([])
    expect(whats(await recentActivity(w.manager, { projectId: ghostId, kind: 'value' }))).toEqual(['Row valueGhost'])
    // Every feed is as before: by Client, and with no filter at all.
    for (const viewer of [w.manager, w.memberA]) {
      for (const filter of [{}, { clientId: w.client }, { limit: 200 }, { withoutHousekeeping: true }]) {
        const rows = whats(await recentActivity(viewer, filter))
        for (const ghost of ['Row datesGhost', 'Row valueGhost', 'Row otherGhost']) expect(rows).not.toContain(ghost)
      }
    }
  })

  // Last in the file: these write rows through the operations themselves.
  it('a row names its subject: the Deliverable beside a note, the Workstream by its Category', async () => {
    const { setDeliverableState } = await import('@/lib/deliverables')
    const { blockWorkstream } = await import('@/lib/workstreams')
    expect((await setDeliverableState(w.manager, w.A.deliverable, 'in_progress', 'Started on the options', ON)).ok).toBe(true)
    expect((await blockWorkstream(w.manager, w.A.workstream, 'Waiting for the photographs')).ok).toBe(true)
    const rows = await recentActivity(w.admin, { projectId: w.A.id })
    expect(rows.find((r) => r.what === 'Moved a deliverable')).toMatchObject({
      subject_type: 'deliverable', subject_name: 'Kaveri Heights identity: first options', detail: 'Started on the options',
    })
    expect(rows.find((r) => r.what === 'Blocked the workstream')).toMatchObject({
      subject_type: 'workstream', subject_name: 'Branding', detail: 'Waiting for the photographs',
    })
    expect(rows.find((r) => r.what === 'Row stageA')?.subject_name).toBeNull()
  })

  it("the Dashboard's feed leaves out housekeeping: a row of kind other that names no subject, such as a sign-in", async () => {
    const { audit, record } = await import('@/lib/audit')
    await audit(w.admin, 'Signed in')
    await audit(w.admin, 'Added a person', 'Someone New, Member')
    await audit(w.admin, 'Added a task', 'Tidy the files', w.A.id)
    await record(w.admin, { kind: 'other', what: 'Added a client', detail: 'Kept in the feed', subject: { type: 'client', id: w.client }, clientId: w.client })
    const every = whats(await recentActivity(w.admin, { limit: 200 }))
    expect(every).toEqual(expect.arrayContaining(['Signed in', 'Added a person', 'Added a task', 'Added a client', 'Row otherA']))
    const quiet = await recentActivity(w.admin, { limit: 200, withoutHousekeeping: true })
    expect(whats(quiet)).toEqual(expect.arrayContaining(['Added a client', 'Moved a deliverable', 'Row stageA', 'Row datesGhost']))
    for (const gone of ['Signed in', 'Added a person', 'Added a task', 'Row otherA', 'Row otherNone']) expect(whats(quiet)).not.toContain(gone)
    expect(quiet.every((r) => r.kind !== 'other' || r.subject_type !== null)).toBe(true)
    const feed = (await dashboardFor(w.admin, ON)).activity
    expect(whats(feed)).toContain('Added a client')
    expect(feed.every((r) => r.kind !== 'other' || r.subject_type !== null)).toBe(true)
    // A Manager and a Member never saw kind other, so the option changes nothing for them.
    expect(whats(await recentActivity(w.manager, { withoutHousekeeping: true }))).toEqual(whats(await recentActivity(w.manager, {})))
    expect(whats(await recentActivity(w.memberA, { withoutHousekeeping: true }))).toEqual(whats(await recentActivity(w.memberA, {})))
  })

  it('a Member on the Project an Enquiry became is shown no row about that Enquiry; a Manager is', async () => {
    const { setTemplate } = await import('./helpers/world')
    const { winEnquiry } = await import('@/lib/enquiries')
    const { addMember } = await import('@/lib/projects')
    await setTemplate('campaigns', { category: 'campaigns', defaultKind: 'fixed', stages: [], tasks: [], deliverables: [], milestones: [] })
    // The rows above hold SD-26-003 and SD-26-004 by hand: the next code is SD-26-005.
    await run("UPDATE counters SET n = 4 WHERE key = 'project-26'")
    const won = await winEnquiry(w.manager, w.enquiries.open, { projectName: 'Gardens launch', workstreams: [{ category: 'campaigns' }] }, ON)
    if (!won.ok) throw new Error(won.error)
    const projectId = won.data.projectId
    expect(await addMember(w.manager, projectId, w.memberA.id)).toEqual({ ok: true, data: null })
    const aboutEnquiry = <R extends { subject_type: string | null }>(rows: R[]) => rows.filter((r) => r.subject_type === 'enquiry')
    expect(aboutEnquiry(await recentActivity(w.memberA, { projectId }))).toEqual([])
    expect(aboutEnquiry(await recentActivity(w.memberA, { limit: 200 }))).toEqual([])
    expect(aboutEnquiry(await recentActivity(w.manager, { projectId })).map((r) => r.what)).toContain('Marked the enquiry Won')
  })
})

describe('a Completed or Cancelled Project is not late', () => {
  /** A Project of its own with one Fixed-scope Workstream whose Milestone was due yesterday, and a task due then too. */
  async function closedOrNot(code: string, status: string): Promise<void> {
    const e = await put('enquiries', { id: newId(), client_id: w.client, title: `Enquiry ${code}`, stage: 'won', received_on: '2026-10-01', created_by: w.manager.id, created_at: AT })
    const p = await put('projects', { id: newId(), client_id: w.client, enquiry_id: e, code, name: `Project ${code}`, status, start_on: '2026-10-05', created_by: w.manager.id, created_at: AT })
    const ws = await put('workstreams', { id: newId(), project_id: p, category: 'website', kind: 'fixed', start_on: '2026-10-05', created_at: AT })
    await put('milestones', { id: newId(), workstream_id: ws, name: `Milestone ${code}`, due_on: '2026-12-06', created_at: AT })
    await task(p, ws, `Task ${code}`, { assignee_id: w.manager.id, due_on: '2026-12-06' })
  }
  const line = async (code: string) => (await listProjects(w.manager, {}, ON)).find((p) => p.code === code)?.workstreams[0]
  const listed = async (code: string, opts: { projectCode?: string } = {}) =>
    (await calendarMonth(w.manager, '2026-12', opts, ON)).days.flatMap((d) => d.items).filter((i) => i.project_code === code).map((i) => i.title).sort()

  it('listProjects gives its line no late, and the all-Projects calendar leaves it out; an Active one is late and listed', async () => {
    await closedOrNot('SD-26-080', 'completed')
    await closedOrNot('SD-26-081', 'cancelled')
    await closedOrNot('SD-26-082', 'active')
    await closedOrNot('SD-26-083', 'paused')
    for (const code of ['SD-26-080', 'SD-26-081']) {
      expect((await line(code))?.late, code).toBeNull()
      expect(await listed(code), code).toEqual([])
    }
    for (const code of ['SD-26-082', 'SD-26-083']) {
      expect((await line(code))?.late, code).toEqual({ days: 1, was_due_on: '2026-12-06', what: 'milestone', name: `Milestone ${code}` })
      expect(await listed(code), code).toEqual([`Milestone ${code}`, `Task ${code}`])
    }
    // Asked for by its code, a closed Project's month is shown as before.
    expect(await listed('SD-26-080', { projectCode: 'SD-26-080' })).toEqual(['Milestone SD-26-080', 'Task SD-26-080'])
  })
})

describe("the Dashboard's next Cycle", () => {
  it('leaves out a Retainer whose first Cycle is later than next month, as the job does', async () => {
    const before = (await dashboardFor(w.manager, '2026-12-20')).nextCycle
    expect(before).toEqual({ made_on: '2026-12-27', month: '2027-01', retainers: 1 })
    const later = await put('workstreams', { id: newId(), project_id: w.A.id, category: 'social_media', kind: 'retainer', retainer_status: 'running', created_at: AT })
    await put('cycles', { id: newId(), workstream_id: later, month: '2027-02', starts_on: '2027-02-01', ends_on: '2027-02-28', made_by: 'job', created_at: AT })
    expect((await dashboardFor(w.manager, '2026-12-20')).nextCycle).toEqual(before)
  })
})
