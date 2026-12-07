// lib/projects.ts on the test world: scoped reads, the code counter, and every operation's refusals and records.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'
import type { World } from './helpers/world'

// lib/projects.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_uprojects')
const projects = await import('@/lib/projects')
const { all, get, newId, run } = await import('@/lib/db')
const { makeWorld } = await import('./helpers/world')
const { today } = await import('@/lib/format')

const DENIED = { ok: false, error: 'You cannot do that.' }
let w: World

beforeAll(async () => {
  w = await makeWorld()
})
afterAll(async () => {
  await temp.done()
})

describe('reads', () => {
  it('a Member sees exactly their own Project; Admin and Manager see both; the Client Level sees none', async () => {
    expect((await projects.listProjects(w.memberA)).map((p) => p.code)).toEqual(['SD-26-001'])
    expect((await projects.listProjects(w.manager)).map((p) => p.code)).toEqual(['SD-26-002', 'SD-26-001'])
    expect(await projects.listProjects(w.outsider)).toEqual([])
    expect(await projects.listProjects(w.clientLevel)).toEqual([])
  })

  it('rows carry the roll-up and no money', async () => {
    const [a] = await projects.listProjects(w.memberA, {}, '2026-12-07')
    expect(a).toMatchObject({
      id: w.A.id, client_id: w.client, client_name: 'Kaveri Estates', status: 'active', owner_name: 'Meera Manager',
      progress: 0, delayed: false, blocked: 0, categories: ['branding'], archived_at: null,
    })
    expect(Object.keys(a).some((k) => k.startsWith('agreed'))).toBe(false)
  })

  it('filters by status, Client and text; archived ones appear only when asked', async () => {
    expect(await projects.listProjects(w.manager, { status: 'paused' })).toEqual([])
    expect((await projects.listProjects(w.manager, { clientId: w.client })).length).toBe(2)
    expect((await projects.listProjects(w.manager, { q: 'website' })).map((p) => p.code)).toEqual(['SD-26-002'])
    expect((await projects.listProjects(w.manager, { q: 'sd-26-001' })).map((p) => p.code)).toEqual(['SD-26-001'])
    expect(await projects.listProjects(w.manager, { q: '100%' })).toEqual([])
  })

  it('the page: null for a Project the viewer is not on; otherwise members, Contacts and Workstreams', async () => {
    expect(await projects.projectPage(w.memberA, 'SD-26-002')).toBeNull()
    expect(await projects.projectPage(w.memberA, 'SD-99-999')).toBeNull()
    expect(await projects.projectPage(w.clientLevel, 'SD-26-001')).toBeNull()
    const page = await projects.projectPage(w.memberA, 'SD-26-001')
    expect(page?.project.id).toBe(w.A.id)
    expect(page?.client).toEqual({ id: w.client, name: 'Kaveri Estates', industry: null, city: 'Bengaluru' })
    expect(page?.members.map((m) => m.user_id)).toEqual([w.memberA.id])
    expect(page?.workstreams).toEqual([
      {
        id: w.A.workstream, category: 'branding', kind: 'fixed', stage_name: 'Discovery', progress: 0, delayed: false, blocked_reason: null,
        blocked_at: null, retainer_status: null, cycle_month: null, done_on: null, late: null, out_of_scope: 0,
      },
    ])
    expect(page?.owner_name).toBe('Meera Manager')
    expect(page?.archived_categories).toEqual([])
  })

  it('a dated, unfinished Milestone makes the Workstream and the Project Delayed; a Blocked one is counted', async () => {
    await run('UPDATE milestones SET due_on = ? WHERE id = ?', '2026-12-01', w.B.milestone)
    await run("UPDATE workstreams SET blocked_at = ?, blocked_reason = 'Waiting for the logo files' WHERE id = ?", '2026-12-02', w.B.workstream)
    const [b] = await projects.listProjects(w.manager, { q: 'SD-26-002' }, '2026-12-07')
    expect(b).toMatchObject({ delayed: true, blocked: 1 })
    const page = await projects.projectPage(w.manager, 'SD-26-002', '2026-12-07')
    expect(page?.workstreams[0]).toMatchObject({ delayed: true, blocked_reason: 'Waiting for the logo files' })
    expect((await projects.projectPage(w.manager, 'SD-26-002', '2026-12-01'))?.workstreams[0].delayed).toBe(false)
    await run('UPDATE milestones SET due_on = NULL WHERE id = ?', w.B.milestone)
    await run('UPDATE workstreams SET blocked_at = NULL, blocked_reason = NULL WHERE id = ?', w.B.workstream)
  })
})

describe('project codes', () => {
  it('count per year from the counter the world holds', async () => {
    expect(await projects.nextProjectCode('2026-12-10')).toBe('SD-26-003')
    expect(await projects.nextProjectCode('2026-12-10')).toBe('SD-26-004')
    expect(await projects.nextProjectCode('2027-01-05')).toBe('SD-27-001')
  })

  it('two at once never share a code', async () => {
    const codes = await Promise.all([1, 2, 3, 4, 5].map(() => projects.nextProjectCode('2031-01-01')))
    expect(new Set(codes).size).toBe(5)
  })
})

describe('createProject', () => {
  const enquiry = async (clientId = w.client) =>
    put('enquiries', { id: newId(), client_id: clientId, title: 'Another', stage: 'won', received_on: '2026-10-01', created_at: '2026-11-02T04:30:00.000Z' })

  it('makes a Project with the next code and puts the owner on it', async () => {
    const enq = await enquiry()
    const r = await projects.createProject(w.manager, { clientId: w.client, enquiryId: enq, name: ' Social retainer ', ownerId: w.memberB.id, dueOn: '2027-02-01' }, '2026-12-10')
    expect(r).toEqual({ ok: true, data: { id: expect.any(String), code: 'SD-26-005' } })
    if (!r.ok) return
    const row = await get<{ name: string; status: string; priority: string; owner_id: string; due_on: string; created_by: string }>('SELECT * FROM projects WHERE id = ?', r.data.id)
    expect(row).toMatchObject({ name: 'Social retainer', status: 'active', priority: 'normal', owner_id: w.memberB.id, due_on: '2027-02-01', created_by: w.manager.id })
    expect((await all('SELECT user_id FROM project_members WHERE project_id = ?', r.data.id)).length).toBe(1)
  })

  it('refuses a second Project for one Enquiry, a wrong Client, a bad date, an empty name and a Client-Level owner', async () => {
    const enq = await enquiry()
    expect((await projects.createProject(w.manager, { clientId: w.client, enquiryId: w.enquiries.wonA, name: 'X' })).ok).toBe(false)
    expect(await projects.createProject(w.manager, { clientId: w.client, enquiryId: w.enquiries.wonA, name: 'X' })).toEqual({ ok: false, error: 'That Enquiry already has a Project.' })
    expect(await projects.createProject(w.manager, { clientId: 'other', enquiryId: enq, name: 'X' })).toEqual({ ok: false, error: 'That was not found.' })
    expect(await projects.createProject(w.manager, { clientId: w.client, enquiryId: enq, name: 'X', dueOn: '2027-02-31' })).toEqual({ ok: false, error: 'Write the date as day, month and year.' })
    expect(await projects.createProject(w.manager, { clientId: w.client, enquiryId: enq, name: '  ' })).toEqual({ ok: false, error: 'Give the Project a name.' })
    expect((await projects.createProject(w.manager, { clientId: w.client, enquiryId: enq, name: 'X', ownerId: w.clientLevel.id })).ok).toBe(false)
    expect((await projects.createProject(w.manager, { clientId: w.client, enquiryId: enq, name: 'X', ownerId: w.inactive.id })).ok).toBe(false)
    expect(await get('SELECT 1 AS one FROM projects WHERE enquiry_id = ?', enq)).toBeUndefined()
  })
})

describe('operations', () => {
  it('every operation as a Member is refused', async () => {
    const a = w.memberA
    expect(await projects.createProject(a, { clientId: w.client, enquiryId: w.enquiries.open, name: 'X' })).toEqual(DENIED)
    expect(await projects.updateProject(a, w.A.id, { name: 'Y' })).toEqual(DENIED)
    expect(await projects.setProjectStatus(a, w.A.id, 'paused')).toEqual(DENIED)
    expect(await projects.addMember(a, w.A.id, w.outsider.id)).toEqual(DENIED)
    expect(await projects.removeMember(a, w.A.id, w.memberA.id)).toEqual(DENIED)
    expect(await projects.setProjectContacts(a, w.A.id, [w.contacts[0]])).toEqual(DENIED)
    expect(await projects.archiveProject(a, w.A.id)).toEqual(DENIED)
    expect(await projects.restoreProject(a, w.A.id)).toEqual(DENIED)
    expect(await projects.updateProject(w.clientLevel, w.A.id, { name: 'Y' })).toEqual(DENIED)
  })

  it('a missing Project is "not found"', async () => {
    expect(await projects.updateProject(w.manager, 'nope', { name: 'Y' })).toEqual({ ok: false, error: 'That was not found.' })
    expect(await projects.setProjectStatus(w.manager, 'nope', 'paused')).toEqual({ ok: false, error: 'That was not found.' })
  })

  it('a date change writes a dates record with old and new; an unchanged date writes none', async () => {
    expect((await projects.updateProject(w.manager, w.A.id, { due_on: '2027-01-31', name: 'Kaveri Heights identity', priority: 'high' })).ok).toBe(true)
    expect((await projects.updateProject(w.manager, w.A.id, { due_on: '2027-01-31' })).ok).toBe(true)
    const rows = await all<{ kind: string; old_value: string | null; new_value: string | null; subject_id: string }>(
      "SELECT kind, old_value, new_value, subject_id FROM activity WHERE kind = 'dates' AND project_id = ?",
      w.A.id,
    )
    expect(rows).toEqual([{ kind: 'dates', old_value: null, new_value: '2027-01-31', subject_id: w.A.id }])
    expect((await get<{ priority: string }>('SELECT priority FROM projects WHERE id = ?', w.A.id))?.priority).toBe('high')
    expect((await projects.updateProject(w.manager, w.A.id, { due_on: '' })).ok).toBe(true)
    expect((await get<{ due_on: string | null }>('SELECT due_on FROM projects WHERE id = ?', w.A.id))?.due_on).toBeNull()
  })

  it('changing the owner records an assignment and puts the new owner on the Project', async () => {
    expect((await projects.updateProject(w.admin, w.B.id, { owner_id: w.outsider.id })).ok).toBe(true)
    expect(await get('SELECT 1 AS one FROM project_members WHERE project_id = ? AND user_id = ?', w.B.id, w.outsider.id)).toBeTruthy()
    const row = await get<{ old_value: string; new_value: string }>("SELECT old_value, new_value FROM activity WHERE kind = 'assignment' AND subject_id = ?", w.B.id)
    expect(row).toEqual({ old_value: 'Meera Manager', new_value: 'Omar Outsider' })
    await run('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', w.B.id, w.outsider.id)
    await run('UPDATE projects SET owner_id = ? WHERE id = ?', w.manager.id, w.B.id)
  })

  it('refuses unknown fields', async () => {
    expect((await projects.updateProject(w.manager, w.A.id, { code: 'SD-1' } as never)).ok).toBe(false)
  })

  it('setProjectStatus stores the note and the day and records a status change', async () => {
    expect(await projects.setProjectStatus(w.manager, w.A.id, 'paused', 'Client moved the date', '2026-12-07')).toEqual({ ok: true, data: null })
    expect(await get('SELECT status, status_changed_on, status_note FROM projects WHERE id = ?', w.A.id)).toEqual({
      status: 'paused', status_changed_on: '2026-12-07', status_note: 'Client moved the date',
    })
    const rec = await get("SELECT old_value, new_value, detail FROM activity WHERE kind = 'status' AND subject_id = ?", w.A.id)
    expect(rec).toEqual({ old_value: 'Active', new_value: 'Paused', detail: 'Client moved the date' })
    expect((await projects.setProjectStatus(w.manager, w.A.id, 'active')).ok).toBe(true)
    expect(await get('SELECT status_changed_on, status_note FROM projects WHERE id = ?', w.A.id)).toEqual({ status_changed_on: today(), status_note: null })
    expect((await projects.setProjectStatus(w.manager, w.A.id, 'finished' as never)).ok).toBe(false)
  })

  it('members: add, add again, notice, refuse removal with an open task, remove when done', async () => {
    expect(await projects.addMember(w.manager, w.A.id, w.clientLevel.id)).toMatchObject({ ok: false })
    expect(await projects.addMember(w.manager, w.A.id, w.inactive.id)).toMatchObject({ ok: false })
    const notices = async () => (await all("SELECT 1 FROM notices WHERE user_id = ? AND kind = 'project-added'", w.outsider.id)).length
    const before = await notices()
    expect(await projects.addMember(w.manager, w.A.id, w.outsider.id)).toEqual({ ok: true, data: null })
    expect(await projects.addMember(w.manager, w.A.id, w.outsider.id)).toEqual({ ok: true, data: null })
    expect((await all('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?', w.A.id, w.outsider.id)).length).toBe(1)
    expect(await notices()).toBe(before + 1)
    expect((await projects.projectPage(w.outsider, 'SD-26-001'))?.project.id).toBe(w.A.id)

    expect(await projects.removeMember(w.manager, w.A.id, w.memberA.id)).toEqual({ ok: false, error: 'They still have open tasks on this project.' })
    expect(await projects.removeMember(w.manager, w.A.id, w.outsider.id)).toEqual({ ok: true, data: null })
    expect(await projects.removeMember(w.manager, w.A.id, w.outsider.id)).toEqual({ ok: false, error: 'That was not found.' })
    expect(await projects.projectPage(w.outsider, 'SD-26-001')).toBeNull()

    await run("UPDATE tasks SET state = 'done' WHERE id = ?", w.A.task)
    expect(await projects.removeMember(w.manager, w.A.id, w.memberA.id)).toEqual({ ok: true, data: null })
    await run("UPDATE tasks SET state = 'todo' WHERE id = ?", w.A.task)
    await projects.addMember(w.manager, w.A.id, w.memberA.id)
    expect((await all("SELECT 1 FROM activity WHERE kind = 'assignment' AND project_id = ?", w.A.id)).length).toBeGreaterThanOrEqual(4)
  })

  it('the Project’s owner is not taken off it until another is chosen', async () => {
    const on = async () => (await all('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?', w.A.id, w.memberB.id)).length
    expect(await projects.updateProject(w.manager, w.A.id, { owner_id: w.memberB.id })).toEqual({ ok: true, data: null })
    expect(await projects.removeMember(w.manager, w.A.id, w.memberB.id)).toEqual({ ok: false, error: 'Choose another manager for this project first.' })
    expect(await on()).toBe(1)
    expect(await projects.updateProject(w.manager, w.A.id, { owner_id: w.manager.id })).toEqual({ ok: true, data: null })
    expect(await projects.removeMember(w.manager, w.A.id, w.memberB.id)).toEqual({ ok: true, data: null })
    expect(await on()).toBe(0)
  })

  it('an id with a NUL character in it names nobody: the owner is not taken off by one', async () => {
    // Postgres cannot hold a NUL. Were it simply taken out on the way to the database, the id below would not equal
    // the owner's when the operation compares them, and would then match the owner's row.
    const on = async () => (await all('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?', w.A.id, w.memberB.id)).length
    expect(await projects.updateProject(w.manager, w.A.id, { owner_id: w.memberB.id })).toEqual({ ok: true, data: null })
    expect(await on()).toBe(1)
    expect(await projects.removeMember(w.manager, w.A.id, `${w.memberB.id}\u0000`)).toEqual({ ok: false, error: 'That was not found.' })
    expect(await projects.removeMember(w.manager, w.A.id, `\u0000${w.memberB.id}`)).toEqual({ ok: false, error: 'That was not found.' })
    expect(await on()).toBe(1)
    expect(await projects.updateProject(w.manager, w.A.id, { owner_id: w.manager.id })).toEqual({ ok: true, data: null })
    expect(await projects.removeMember(w.manager, w.A.id, w.memberB.id)).toEqual({ ok: true, data: null })
    expect(await on()).toBe(0)
  })

  it('Contacts: only the Client’s own, replaced as a set', async () => {
    const other = await put('clients', { id: newId(), name: 'Other Co', created_at: '2026-11-02T04:30:00.000Z' })
    const stranger = await put('contacts', { id: newId(), client_id: other, name: 'Stranger', created_at: '2026-11-02T04:30:00.000Z' })
    expect((await projects.setProjectContacts(w.manager, w.A.id, [w.contacts[0], stranger])).ok).toBe(false)
    expect(await projects.setProjectContacts(w.manager, w.A.id, [w.contacts[0], w.contacts[1], w.contacts[1]])).toEqual({ ok: true, data: null })
    expect((await projects.projectPage(w.manager, 'SD-26-001'))?.contacts.map((c) => c.name)).toEqual(['Priya Kaveri', 'Rahul Iyer'])
    expect((await projects.setProjectContacts(w.manager, w.A.id, [w.contacts[1]])).ok).toBe(true)
    expect((await projects.projectPage(w.manager, 'SD-26-001'))?.contacts.map((c) => c.name)).toEqual(['Rahul Iyer'])
    expect((await projects.setProjectContacts(w.manager, w.A.id, [])).ok).toBe(true)
    expect((await projects.projectPage(w.manager, 'SD-26-001'))?.contacts).toEqual([])
  })

  it('archive hides from the list and restore brings it back; both are recorded', async () => {
    expect(await projects.archiveProject(w.manager, w.B.id)).toEqual({ ok: true, data: null })
    expect((await projects.listProjects(w.manager)).map((p) => p.code)).not.toContain('SD-26-002')
    expect((await projects.listProjects(w.manager, { archived: true })).map((p) => p.code)).toContain('SD-26-002')
    expect(await projects.restoreProject(w.manager, w.B.id)).toEqual({ ok: true, data: null })
    expect((await projects.listProjects(w.manager)).map((p) => p.code)).toContain('SD-26-002')
    expect((await all("SELECT what FROM activity WHERE kind = 'status' AND subject_id = ?", w.B.id)).length).toBe(2)
  })
})

describe('wrong-shaped arguments', () => {
  it('setProjectContacts refuses anything but a list of this Client’s Contact ids, throws nothing and changes nothing', async () => {
    const other = await put('clients', { id: newId(), name: 'Third Co', created_at: '2026-11-02T04:30:00.000Z' })
    const foreign = await put('contacts', { id: newId(), client_id: other, name: 'Outsider Contact', created_at: '2026-11-02T04:30:00.000Z' })
    expect(await projects.setProjectContacts(w.manager, w.A.id, [w.contacts[0]])).toEqual({ ok: true, data: null })
    const now = () => all('SELECT contact_id FROM project_contacts WHERE project_id = ? ORDER BY contact_id', w.A.id)
    const before = await now()
    const shapes: unknown[] = [5, -1, 1.5, true, {}, { id: 'x' }, null, 'x', [5], [''], [null], [{}], [`${foreign},${w.contacts[1]}`]]
    for (const bad of shapes) {
      expect(await projects.setProjectContacts(w.manager, w.A.id, bad as string[]), JSON.stringify(bad)).toEqual({ ok: false, error: 'Choose only this Client’s Contacts.' })
    }
    expect(await now()).toEqual(before)
  })
})
