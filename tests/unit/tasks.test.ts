// lib/tasks.ts on the test world: making tasks and subtasks, assigning, states, "blocked by", comments, checklists,
// the list and its filters, the detail read, which tasks count, and a Member's limits on every operation: their own
// tasks only, no hand-offs, nothing on another Project, and nothing at all for a Member who is on no Project.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'
import type { World } from './helpers/world'
import type { User } from '@/lib/types'

// lib/tasks.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_utasks')
const tk = await import('@/lib/tasks')
const { all, get, newId, run } = await import('@/lib/db')
const { makeWorld } = await import('./helpers/world')
const { dashboardFor } = await import('@/lib/dashboard')
const { workload } = await import('@/lib/team')

const DENIED = { ok: false, error: 'You cannot do that.' }
const MISSING = { ok: false, error: 'That was not found.' }
const OK = { ok: true, data: null }
const LOOP = { ok: false, error: 'That would make the tasks wait on each other.' }
const AT = '2026-11-02T04:30:00.000Z'
const ON = '2027-03-10'
let w: World

beforeAll(async () => {
  w = await makeWorld()
})

afterAll(async () => {
  await temp.done()
})

/** Makes a task as `manager` and answers its id. */
async function make(input: Partial<Parameters<typeof tk.createTask>[1]> & { title: string }, on = ON): Promise<string> {
  const r = await tk.createTask(w.manager, { workstreamId: w.A.workstream, ...input }, on)
  if (!r.ok) throw new Error(`createTask: ${r.error}`)
  return r.data.id
}

const taskRow = (id: string) => get<Record<string, unknown>>('SELECT * FROM tasks WHERE id = ?', id)
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort()
const count = async (sql: string, ...params: string[]) => (await get<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, ...params))!.n

describe('making tasks and subtasks (manager)', () => {
  it('makes a task, a subtask, and refuses a subtask of a subtask', async () => {
    const parent = await make({ title: 'Draft the logo', assigneeId: w.memberA.id, dueOn: '2027-03-20', priority: 'high' })
    const row = await taskRow(parent)
    expect(row).toMatchObject({ project_id: w.A.id, workstream_id: w.A.workstream, assignee_id: w.memberA.id, priority: 'high', due_on: '2027-03-20', parent_id: null, created_by: w.manager.id })

    const sub = await make({ title: 'Sketch three marks', parentId: parent })
    expect((await taskRow(sub))!.parent_id).toBe(parent)

    expect(await tk.createTask(w.manager, { workstreamId: w.A.workstream, title: 'Too deep', parentId: sub })).toEqual({ ok: false, error: 'A subtask cannot have subtasks.' })
    expect(await tk.createTask(w.manager, { workstreamId: w.A.workstream, title: 'Elsewhere', parentId: w.B.task })).toEqual({
      ok: false,
      error: 'A subtask must be on the same workstream as its task.',
    })
  })

  it('checks the title, the dates, the estimate, the Stage, the Deliverable and the assignee', async () => {
    const base = { workstreamId: w.A.workstream }
    expect(await tk.createTask(w.manager, { ...base, title: '   ' })).toEqual({ ok: false, error: 'Give the task a title of 1 to 200 characters.' })
    expect(await tk.createTask(w.manager, { ...base, title: 'x'.repeat(201) })).toEqual({ ok: false, error: 'Give the task a title of 1 to 200 characters.' })
    expect((await tk.createTask(w.manager, { ...base, title: 'x'.repeat(200) })).ok).toBe(true)
    expect(await tk.createTask(w.manager, { ...base, title: 'Dates', startOn: '2027-03-05', dueOn: '2027-03-04' })).toEqual({ ok: false, error: 'The start date is after the due date.' })
    expect(await tk.createTask(w.manager, { ...base, title: 'Dates', dueOn: '2027-02-30' })).toEqual({ ok: false, error: 'Write the date as day, month and year.' })
    expect(await tk.createTask(w.manager, { ...base, title: 'Big', estimateHours: 1000 })).toEqual({ ok: false, error: 'The estimate is 0 to 999.99 hours.' })
    expect(await tk.createTask(w.manager, { ...base, title: 'Big', estimateHours: -1 })).toEqual({ ok: false, error: 'The estimate is 0 to 999.99 hours.' })
    const fine = await make({ title: 'Estimated', estimateHours: 999.99, stageId: w.A.stages[1], deliverableId: w.A.deliverable, recurring: true })
    expect(await taskRow(fine)).toMatchObject({ estimate_hours: 999.99, stage_id: w.A.stages[1], deliverable_id: w.A.deliverable, recurring: 1 })
    expect(await tk.createTask(w.manager, { ...base, title: 'Wrong stage', stageId: w.B.stages[0] })).toEqual({ ok: false, error: 'Choose a stage of this workstream.' })
    expect(await tk.createTask(w.manager, { ...base, title: 'Wrong deliverable', deliverableId: w.B.deliverable })).toEqual({ ok: false, error: 'Choose a deliverable of this workstream.' })
    for (const who of [w.inactive.id, w.clientLevel.id, 'nobody']) {
      expect(await tk.createTask(w.manager, { ...base, title: 'Given', assigneeId: who })).toEqual({ ok: false, error: 'Choose an active Admin, Manager or Member.' })
    }
    expect(await tk.createTask(w.manager, { workstreamId: 'nope', title: 'Nowhere' })).toEqual(MISSING)
  })

  it('puts a task on a Retainer into the Cycle for the current month', async () => {
    const r = await put('workstreams', { id: newId(), project_id: w.A.id, category: 'social_media', kind: 'retainer', retainer_status: 'running', created_at: AT })
    const march = await put('cycles', { id: newId(), workstream_id: r, month: '2027-03', starts_on: '2027-03-01', ends_on: '2027-03-31', made_by: 'job', created_at: AT })
    const april = await put('cycles', { id: newId(), workstream_id: r, month: '2027-04', starts_on: '2027-04-01', ends_on: '2027-04-30', made_by: 'job', created_at: AT })
    const t = await make({ workstreamId: r, title: 'Content calendar' }, '2027-03-15')
    expect((await taskRow(t))!.cycle_id).toBe(march)
    const given = await make({ workstreamId: r, title: 'April posts', cycleId: april }, '2027-03-15')
    expect((await taskRow(given))!.cycle_id).toBe(april)
    const sub = await make({ workstreamId: r, title: 'April post copy', parentId: given }, '2027-03-15')
    expect((await taskRow(sub))!.cycle_id).toBe(april)
    expect(await tk.createTask(w.manager, { workstreamId: w.A.workstream, title: 'Not here', cycleId: march })).toEqual({ ok: false, error: 'Choose a cycle of this workstream.' })
    const listed = await tk.listTasks(w.manager, { cycleId: april }, '2027-03-15')
    expect(ids(listed)).toEqual([given])
    await run('UPDATE workstreams SET archived_at = ? WHERE id = ?', AT, r)
  })

  it('records the assignment and tells the assignee, not when they gave it to themselves', async () => {
    const before = await count("notices WHERE user_id = ? AND kind = 'task-assigned'", w.memberA.id)
    const t = await make({ title: 'Brand book outline', assigneeId: w.memberA.id })
    expect(await count("notices WHERE user_id = ? AND kind = 'task-assigned'", w.memberA.id)).toBe(before + 1)
    const a = await get<{ old_value: string | null; new_value: string }>("SELECT old_value, new_value FROM activity WHERE kind = 'assignment' AND subject_id = ?", t)
    expect(a).toEqual({ old_value: null, new_value: 'Arjun Member' })
    const mine = await tk.createTask(w.manager, { workstreamId: w.A.workstream, title: 'My own', assigneeId: w.manager.id })
    expect(mine.ok).toBe(true)
    expect(await count("notices WHERE user_id = ? AND kind = 'task-assigned'", w.manager.id)).toBe(0)
  })
})

describe('assigning (manager)', () => {
  it('assigning to someone not on the Project puts them on it: two assignment records and one notice', async () => {
    const t = await make({ title: 'Hand to the outsider', assigneeId: w.memberA.id })
    const assignments = await count("activity WHERE kind = 'assignment'")
    expect(await tk.assignTask(w.manager, t, w.outsider.id)).toEqual(OK)
    expect(await get('SELECT user_id FROM project_members WHERE project_id = ? AND user_id = ?', w.A.id, w.outsider.id)).toEqual({ user_id: w.outsider.id })
    const rows = await all<{ what: string; old_value: string | null; new_value: string | null }>(
      "SELECT what, old_value, new_value FROM activity WHERE kind = 'assignment' AND new_value = 'Omar Outsider' ORDER BY what",
    )
    expect(await count("activity WHERE kind = 'assignment'")).toBe(assignments + 2)
    expect(rows).toEqual([
      { what: 'Added a member', old_value: null, new_value: 'Omar Outsider' },
      { what: 'Assigned the task', old_value: 'Arjun Member', new_value: 'Omar Outsider' },
    ])
    expect(await count("notices WHERE user_id = ? AND kind = 'task-assigned'", w.outsider.id)).toBe(1)
    expect(await count("notices WHERE user_id = ? AND kind = 'project-added'", w.outsider.id)).toBe(1)

    // Unassigning: recorded, nobody told. Then the outsider goes back to being on no Project, for the tests below.
    expect(await tk.assignTask(w.manager, t, null)).toEqual(OK)
    expect((await taskRow(t))!.assignee_id).toBeNull()
    expect(await tk.assignTask(w.manager, t, w.inactive.id)).toEqual({ ok: false, error: 'Choose an active Admin, Manager or Member.' })
    await run('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', w.A.id, w.outsider.id)
  })
})

describe('changing a task (manager)', () => {
  it('records each changed date with the old and new values', async () => {
    const t = await make({ title: 'Moodboard', dueOn: '2027-03-12' })
    expect(await tk.updateTask(w.manager, t, { dueOn: '2027-03-19', title: 'Moodboard v2' })).toEqual(OK)
    expect(await all("SELECT what, old_value, new_value FROM activity WHERE kind = 'dates' AND subject_id = ?", t)).toEqual([
      { what: 'Changed the due date', old_value: '2027-03-12', new_value: '2027-03-19' },
    ])
    expect(await tk.updateTask(w.manager, t, { startOn: '2027-03-01' })).toEqual(OK)
    expect(await count("activity WHERE kind = 'dates' AND subject_id = ?", t)).toBe(2)
    expect(await tk.updateTask(w.manager, t, { startOn: '2027-03-25' })).toEqual({ ok: false, error: 'The start date is after the due date.' })
    expect(await taskRow(t)).toMatchObject({ title: 'Moodboard v2', start_on: '2027-03-01', due_on: '2027-03-19' })
  })

  it('moves a task under another, but never a task that has subtasks', async () => {
    const p = await make({ title: 'Parent one' })
    const q = await make({ title: 'Parent two' })
    const child = await make({ title: 'Child', parentId: q })
    expect(await tk.updateTask(w.manager, p, { parentId: q })).toEqual(OK)
    expect(await tk.updateTask(w.manager, q, { parentId: p })).toEqual({ ok: false, error: 'A subtask cannot have subtasks.' })
    const r = await make({ title: 'Parent three' })
    expect(await tk.updateTask(w.manager, q, { parentId: r })).toEqual({ ok: false, error: 'A task with subtasks cannot become a subtask.' })
    expect(await tk.updateTask(w.manager, child, { parentId: null })).toEqual(OK)
    expect((await taskRow(child))!.parent_id).toBeNull()
  })

  it('archives a task with its subtasks and restores them together', async () => {
    const p = await make({ title: 'Archive me' })
    const s = await make({ title: 'And me', parentId: p })
    expect(await tk.archiveTask(w.manager, p)).toEqual(OK)
    expect((await taskRow(s))!.archived_at).not.toBeNull()
    expect(await tk.restoreTask(w.manager, s)).toEqual({ ok: false, error: 'Restore its task first.' })
    expect(await tk.updateTask(w.manager, p, { title: 'Nope' })).toEqual({ ok: false, error: 'Restore the task first.' })
    expect(ids(await tk.listTasks(w.manager, { archived: true, q: 'Archive me' }))).toEqual([p])
    expect(ids(await tk.listTasks(w.manager, { q: 'Archive me' }))).toEqual([])
    expect(await tk.restoreTask(w.manager, p)).toEqual(OK)
    expect((await taskRow(s))!.archived_at).toBeNull()
  })
})

describe('states', () => {
  it('In review takes a reviewer (the Project\'s Manager by default) and tells them; Done sets done_at', async () => {
    const t = await make({ title: 'Review flow', assigneeId: w.memberA.id })
    const told = await count("notices WHERE user_id = ? AND kind = 'task-review'", w.manager.id)
    expect(await tk.setTaskState(w.memberA, t, 'in_review', { reviewerId: w.memberB.id })).toEqual({ ok: false, error: 'Choose an Admin or Manager to review it.' })
    expect(await tk.setTaskState(w.memberA, t, 'in_review')).toEqual(OK)
    expect(await taskRow(t)).toMatchObject({ state: 'in_review', reviewer_id: w.manager.id })
    expect(await count("notices WHERE user_id = ? AND kind = 'task-review'", w.manager.id)).toBe(told + 1)
    expect(await tk.setTaskState(w.manager, t, 'done')).toEqual(OK)
    expect((await taskRow(t))!.done_at).not.toBeNull()
    expect(await tk.setTaskState(w.memberA, t, 'in_progress')).toEqual(OK)
    expect(await taskRow(t)).toMatchObject({ state: 'in_progress', done_at: null, reviewer_id: null })
    expect(await tk.setTaskState(w.memberA, t, 'in_review', { reviewerId: w.admin.id })).toEqual(OK)
    expect((await taskRow(t))!.reviewer_id).toBe(w.admin.id)
    expect(await tk.setTaskState(w.memberA, t, 'nonsense' as never)).toEqual({ ok: false, error: 'Choose a state from the list.' })
    expect(await get("SELECT kind, project_id FROM activity WHERE what = 'Moved a task' ORDER BY at DESC LIMIT 1")).toEqual({ kind: 'other', project_id: w.A.id })
  })
})

describe('changing the reviewer of a task In review', () => {
  const second = { id: '', name: 'Kabir Manager' }
  beforeAll(async () => {
    second.id = await put('users', { id: newId(), email: 'kabir.manager@world.test', name: second.name, level: 'manager', job: null, theme: 'lavender', active: 1, client_id: null, password_hash: 'unusable', created_at: AT })
  })
  const changed = (id: string) => count("activity WHERE what = 'Changed the reviewer' AND detail LIKE ?", `${id}%`)
  const reviewNotices = (userId: string) => count("notices WHERE user_id = ? AND kind = 'task-review'", userId)
  const allRows = async () => ({ activity: await count('activity'), notices: await count('notices') })

  it('a Manager changes it to another Manager: the row, one record, one notice for the new reviewer only', async () => {
    const t = await make({ title: 'Reviewer swap', assigneeId: w.memberA.id })
    expect(await tk.setTaskState(w.memberA, t, 'in_review')).toEqual(OK)
    expect((await taskRow(t))!.reviewer_id).toBe(w.manager.id)
    const oldTold = await reviewNotices(w.manager.id)
    const newTold = await reviewNotices(second.id)
    expect(await tk.setTaskState(w.manager, t, 'in_review', { reviewerId: second.id })).toEqual(OK)
    expect(await taskRow(t)).toMatchObject({ state: 'in_review', reviewer_id: second.id })
    expect(await all("SELECT kind, detail, project_id, user_id FROM activity WHERE what = 'Changed the reviewer' AND detail LIKE 'Reviewer swap%'")).toEqual([
      { kind: 'other', detail: 'Reviewer swap: Meera Manager → Kabir Manager', project_id: w.A.id, user_id: w.manager.id },
    ])
    expect(await reviewNotices(second.id)).toBe(newTold + 1)
    expect(await reviewNotices(w.manager.id)).toBe(oldTold)
  })

  it('a Member as reviewer is refused and nothing changes; the same reviewer again writes nothing', async () => {
    const t = await make({ title: 'Reviewer kept', assigneeId: w.memberA.id })
    expect(await tk.setTaskState(w.memberA, t, 'in_review')).toEqual(OK)
    const before = await allRows()
    expect(await tk.setTaskState(w.manager, t, 'in_review', { reviewerId: w.memberA.id })).toEqual({ ok: false, error: 'Choose an Admin or Manager to review it.' })
    expect(await tk.setTaskState(w.manager, t, 'in_review', { reviewerId: w.inactive.id })).toEqual({ ok: false, error: 'Choose an Admin or Manager to review it.' })
    expect((await taskRow(t))!.reviewer_id).toBe(w.manager.id)
    expect(await allRows()).toEqual(before)
    expect(await tk.setTaskState(w.manager, t, 'in_review', { reviewerId: w.manager.id })).toEqual(OK)
    expect(await tk.setTaskState(w.manager, t, 'in_review')).toEqual(OK)
    expect(await allRows()).toEqual(before)
    expect(await changed('Reviewer kept')).toBe(0)
  })

  it('the assignee may change it too, from nobody; someone who may not move the task gets the answer setTaskState gives', async () => {
    const t = await make({ title: 'Reviewer rules', assigneeId: w.memberA.id })
    expect(await tk.setTaskState(w.memberA, t, 'in_review')).toEqual(OK)
    await run('UPDATE tasks SET reviewer_id = NULL WHERE id = ?', t) // as when the Project has no Manager
    expect(await tk.setTaskState(w.memberA, t, 'in_review', { reviewerId: w.admin.id })).toEqual(OK)
    expect(await get("SELECT detail FROM activity WHERE what = 'Changed the reviewer' AND detail LIKE 'Reviewer rules%'")).toEqual({ detail: 'Reviewer rules: nobody → Asha Admin' })
    const before = await allRows()
    // The reviewer may move it out of In review, not choose who reviews it.
    const mgrs = await make({ title: 'Reviewer rules, manager’s', assigneeId: w.manager.id })
    expect(await tk.setTaskState(w.manager, mgrs, 'in_review')).toEqual(OK)
    const mid = await allRows()
    expect(await tk.setTaskState(w.memberA, mgrs, 'in_review', { reviewerId: second.id })).toEqual(DENIED)
    expect(await tk.setTaskState(w.memberB, t, 'in_review', { reviewerId: second.id })).toEqual(MISSING)
    expect(await tk.setTaskState(w.outsider, t, 'in_review', { reviewerId: second.id })).toEqual(MISSING)
    expect(await allRows()).toEqual(mid)
    expect(mid.activity).toBeGreaterThan(before.activity)
    expect((await taskRow(t))!.reviewer_id).toBe(w.admin.id)
    expect((await taskRow(mgrs))!.reviewer_id).toBe(w.manager.id)
  })

  // Last in this block: Kabir stops being a Manager.
  it('a reviewer since made a Member has no reviewer’s power', async () => {
    const { changeLevel } = await import('@/lib/people')
    const { addMember } = await import('@/lib/projects')
    expect(await addMember(w.manager, w.A.id, second.id)).toEqual(OK)
    const t = await make({ title: 'Reviewer demoted', assigneeId: w.memberA.id })
    expect(await tk.setTaskState(w.memberA, t, 'in_review', { reviewerId: second.id })).toEqual(OK)
    expect(await changeLevel(w.admin, second.id, 'member')).toEqual(OK)
    const them = (await get<User>('SELECT id, email, name, level, job, theme, active, client_id FROM users WHERE id = ?', second.id))!
    expect(them.level).toBe('member')
    expect(await tk.setTaskState(them, t, 'in_progress')).toEqual(DENIED)
    expect((await tk.taskDetail(them, t))!.can.state).toBe(false)
    expect(await taskRow(t)).toMatchObject({ state: 'in_review', reviewer_id: second.id })
  })
})

describe('can.checklist in the detail', () => {
  it('true for the assignee, an Admin and a Manager; false for another Member on the Project and for an archived task', async () => {
    const t = await make({ title: 'Checklist rights', assigneeId: w.memberA.id })
    const other = await make({ title: 'Checklist rights, other', assigneeId: w.manager.id })
    // memberB on Project A too, so "another Member on the Project".
    await put('project_members', { project_id: w.A.id, user_id: w.memberB.id, added_by: w.manager.id, added_at: AT })
    for (const who of [w.memberA, w.admin, w.manager]) expect((await tk.taskDetail(who, t))!.can.checklist, who.name).toBe(true)
    expect((await tk.taskDetail(w.memberB, t))!.can.checklist).toBe(false)
    expect((await tk.taskDetail(w.memberA, other))!.can.checklist).toBe(false)
    expect(await tk.archiveTask(w.manager, t)).toEqual(OK)
    for (const who of [w.memberA, w.admin, w.manager]) expect((await tk.taskDetail(who, t))!.can.checklist, who.name).toBe(false)
    await run('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', w.A.id, w.memberB.id)
  })
})

describe('blocked by', () => {
  it('refuses a loop of two, of three, and a task waiting on itself; refuses two Projects', async () => {
    const [x, y, z] = [await make({ title: 'Loop X' }), await make({ title: 'Loop Y' }), await make({ title: 'Loop Z' })]
    expect(await tk.addBlockedBy(w.manager, x, y)).toEqual(OK)
    expect(await tk.addBlockedBy(w.manager, y, x)).toEqual(LOOP)
    expect(await tk.addBlockedBy(w.manager, y, z)).toEqual(OK)
    expect(await tk.addBlockedBy(w.manager, z, x)).toEqual(LOOP)
    expect(await tk.addBlockedBy(w.manager, x, x)).toEqual(LOOP)
    expect(await tk.addBlockedBy(w.manager, x, w.B.task)).toEqual({ ok: false, error: 'Both tasks must be on the same project.' })
    expect(await tk.addBlockedBy(w.manager, x, y)).toEqual(OK) // already there: nothing changes

    const blocked = async (id: string) => (await tk.listTasks(w.manager, { q: 'Loop' })).find((r) => r.id === id)!.blocked
    expect(await blocked(x)).toBe(true)
    expect(await blocked(z)).toBe(false)
    const d = (await tk.taskDetail(w.manager, x))!
    expect(d.blockedBy.map((r) => r.id)).toEqual([y])
    expect((await tk.taskDetail(w.manager, y))!.blocks.map((r) => r.id)).toEqual([x])
    expect(await tk.setTaskState(w.manager, y, 'done')).toEqual(OK)
    expect(await blocked(x)).toBe(false)
    expect(await tk.removeBlockedBy(w.manager, x, y)).toEqual(OK)
    expect((await tk.taskDetail(w.manager, x))!.blockedBy).toEqual([])
    // Nothing is rescheduled.
    expect((await taskRow(x))!.due_on).toBeNull()
  })
})

describe('comments and checklists (manager)', () => {
  it('adds, edits and archives comments and checklist items, and the list counts them', async () => {
    const t = await make({ title: 'Counted things', assigneeId: w.memberA.id })
    const c = await tk.addComment(w.manager, t, '  Use the warmer palette.  ')
    expect(c.ok).toBe(true)
    if (!c.ok) return
    expect(await tk.addComment(w.manager, t, ' ')).toEqual({ ok: false, error: 'Write a comment of 1 to 5000 characters.' })
    expect(await tk.addComment(w.manager, t, 'x'.repeat(5001))).toEqual({ ok: false, error: 'Write a comment of 1 to 5000 characters.' })
    expect(await count("notices WHERE user_id = ? AND kind = 'task-comment'", w.memberA.id)).toBeGreaterThan(0)
    expect(await tk.editComment(w.manager, c.data.id, 'Use the cooler palette.')).toEqual(OK)
    const one = await get<{ body: string; edited_at: string | null }>('SELECT body, edited_at FROM task_comments WHERE id = ?', c.data.id)
    expect(one!.body).toBe('Use the cooler palette.')
    expect(one!.edited_at).not.toBeNull()

    const i1 = await tk.addChecklistItem(w.manager, t, 'Pick the colours')
    const i2 = await tk.addChecklistItem(w.manager, t, 'Pick the type')
    expect(i1.ok && i2.ok).toBe(true)
    if (!i1.ok || !i2.ok) return
    expect(await tk.addChecklistItem(w.manager, t, '')).toEqual({ ok: false, error: 'Write an item of 1 to 200 characters.' })
    expect(await tk.toggleChecklistItem(w.manager, i1.data.id, true)).toEqual(OK)
    const s1 = await make({ title: 'Counted sub one', parentId: t })
    await make({ title: 'Counted sub two', parentId: t })
    await tk.setTaskState(w.manager, s1, 'done')

    const row = (await tk.listTasks(w.manager, { q: 'Counted things' }))[0]
    expect(row).toMatchObject({ id: t, subtasks_total: 2, subtasks_done: 1, checklist_total: 2, checklist_done: 1, comments: 1, assignee_name: 'Arjun Member', project_code: w.A.code, category: 'branding' })

    expect(await tk.removeChecklistItem(w.manager, i2.data.id)).toEqual(OK)
    expect(await tk.archiveComment(w.manager, c.data.id)).toEqual(OK)
    const d = (await tk.taskDetail(w.manager, t))!
    expect(d.checklist.map((x) => x.id)).toEqual([i1.data.id])
    expect(d.checklist[0]).toMatchObject({ done: 1, done_by: w.manager.id })
    expect(d.comments).toEqual([])
    expect(d.subtasks.map((s) => s.title).sort()).toEqual(['Counted sub one', 'Counted sub two'])
  })

  it('the detail carries the unarchived links of the task', async () => {
    const t = await make({ title: 'With links' })
    const shown = await put('links', { id: newId(), project_id: w.A.id, task_id: t, label: 'Figma file', url: 'https://figma.com/x', added_by: w.manager.id, added_at: AT })
    await put('links', { id: newId(), project_id: w.A.id, task_id: t, label: 'Old', url: 'https://figma.com/y', added_by: w.manager.id, added_at: AT, archived_at: AT })
    expect((await tk.taskDetail(w.manager, t))!.links.map((l) => l.id)).toEqual([shown])
  })
})

describe('the list and its filters (manager)', () => {
  it('overdue returns exactly the tasks due before the day and not Done', async () => {
    const late = await make({ title: 'Late one', dueOn: '2027-03-09' })
    const lateDone = await make({ title: 'Late but done', dueOn: '2027-03-01' })
    await tk.setTaskState(w.manager, lateDone, 'done')
    const onTheDay = await make({ title: 'Due on the day', dueOn: ON })
    const expected = (
      await all<{ id: string }>(
        `SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
          WHERE t.due_on < ? AND t.state <> 'done' AND t.archived_at IS NULL AND p.archived_at IS NULL AND w.archived_at IS NULL
            AND (t.parent_id IS NULL OR t.assignee_id IS NOT NULL)`,
        ON,
      )
    ).map((r) => r.id)
    const got = ids(await tk.listTasks(w.manager, { due: 'overdue' }, ON))
    expect(got).toEqual(expected.sort())
    expect(got).toEqual(expect.arrayContaining([late, w.A.task, w.B.task]))
    expect(got).not.toContain(lateDone)
    expect(got).not.toContain(onTheDay)
    expect(ids(await tk.listTasks(w.manager, { due: 'overdue', includeDone: true }, ON))).toEqual(got)
  })

  it('each filter returns the tasks that match it and no others', async () => {
    const urgent = await make({ title: 'Filter urgent', priority: 'urgent', assigneeId: w.memberA.id, dueOn: '2027-03-12' })
    const loose = await make({ title: 'Filter loose', dueOn: '2027-04-30' })
    await tk.setTaskState(w.manager, urgent, 'in_progress')
    const bTask = await tk.createTask(w.manager, { workstreamId: w.B.workstream, title: 'Filter on B', description: 'website copy', priority: 'low' })
    expect(bTask.ok).toBe(true)
    const everything = await tk.listTasks(w.manager, {}, ON)
    const pick = (f: (r: (typeof everything)[number]) => boolean) => ids(everything.filter(f))
    const cases: [Parameters<typeof tk.listTasks>[1], string[]][] = [
      [{ projectCode: w.A.code }, pick((r) => r.project_id === w.A.id)],
      [{ projectCode: w.B.code }, pick((r) => r.project_id === w.B.id)],
      [{ category: 'website' }, pick((r) => r.category === 'website')],
      [{ who: w.memberA.id }, pick((r) => r.assignee_id === w.memberA.id)],
      [{ who: 'none' }, pick((r) => r.assignee_id === null)],
      [{ who: 'me' }, pick((r) => r.assignee_id === w.manager.id)],
      [{ state: 'in_progress' }, pick((r) => r.state === 'in_progress')],
      [{ priority: 'urgent' }, pick((r) => r.priority === 'urgent')],
      [{ due: 'today' }, pick((r) => r.due_on === ON)],
      [{ due: 'week' }, pick((r) => !!r.due_on && r.due_on >= ON && r.due_on <= '2027-03-16')],
      [{ due: 'later' }, pick((r) => !!r.due_on && r.due_on > '2027-03-16')],
      [{ due: 'none' }, pick((r) => r.due_on === null)],
      [{ q: 'website' }, pick((r) => /website/i.test(`${r.title} ${r.description ?? ''}`))],
      [{ deliverableId: w.A.deliverable }, pick((r) => r.deliverable_id === w.A.deliverable)],
    ]
    for (const [filter, want] of cases) {
      expect(ids(await tk.listTasks(w.manager, filter, ON)), JSON.stringify(filter)).toEqual(want)
    }
    expect(ids(await tk.listTasks(w.manager, { state: 'in_progress', priority: 'urgent' }, ON))).toEqual([urgent])
    expect(ids(await tk.listTasks(w.manager, { projectCode: w.B.code, priority: 'low' }, ON))).toEqual([bTask.ok ? bTask.data.id : ''])
    expect(pick((r) => r.id === loose)).toEqual([loose])
    expect(ids(await tk.listTasks(w.manager, { q: '100%' }, ON))).toEqual([])
  })

  it('a task counts when top-level or assigned: the list, the dashboard and the workload agree', async () => {
    const parent = await make({ title: 'Tally parent', assigneeId: w.memberB.id, dueOn: '2027-03-11' })
    const assigned = await make({ title: 'Tally assigned sub', parentId: parent, assigneeId: w.memberB.id, dueOn: '2027-03-12' })
    const loose = await make({ title: 'Tally loose sub', parentId: parent, dueOn: '2027-03-12' })
    const listed = await tk.listTasks(w.manager, { q: 'Tally ' }, ON)
    expect(ids(listed)).toEqual([assigned, parent].sort())
    expect(listed.find((r) => r.id === assigned)).toMatchObject({ parent_id: parent, parent_title: 'Tally parent' })
    expect(listed.find((r) => r.id === parent)).toMatchObject({ parent_title: null, subtasks_total: 2 })
    expect((await tk.taskDetail(w.manager, parent))!.subtasks.map((s) => s.id).sort()).toEqual([assigned, loose].sort())

    // memberB was put on Project A by the assignment; the three readers agree on their open tasks.
    const mine = await tk.listTasks(w.memberB, { who: 'me' }, ON)
    const load = (await workload(w.manager, w.memberB.id, ON))[0]
    expect(load.open).toBe(mine.length)
    expect(load.tasks.map((t) => t.id).sort()).toEqual(ids(mine))
    const dash = await dashboardFor(w.memberB, ON)
    const dashIds = [...dash.tasks.overdue, ...dash.tasks.dueToday, ...dash.tasks.upcoming].map((t) => t.id).sort()
    expect(dashIds).toEqual(ids(mine.filter((t) => !!t.due_on && t.due_on <= '2027-03-17')))
    expect(dashIds).toContain(assigned)
    expect(dashIds).not.toContain(loose)
    await tk.archiveTask(w.manager, parent)
    await run('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', w.A.id, w.memberB.id)
  })

  it('across Projects lists only Active and Paused ones; one Project by its code shows its tasks whatever its status', async () => {
    const before = ids(await tk.listTasks(w.manager, { includeDone: true }, ON))
    expect(before).toContain(w.B.task)
    for (const status of ['completed', 'cancelled']) {
      await run('UPDATE projects SET status = ? WHERE id = ?', status, w.B.id)
      const across = await tk.listTasks(w.manager, { includeDone: true }, ON)
      expect(across.some((r) => r.project_code === w.B.code)).toBe(false)
      expect(ids(await tk.listTasks(w.memberB, { who: 'me', includeDone: true }, ON))).toEqual([])
      // The same reading as the dashboard and the Team workload.
      expect((await workload(w.manager, w.memberB.id, ON))[0].open).toBe(0)
      // Asked for by its code, the Project still shows its tasks, and one task still opens.
      expect(ids(await tk.listTasks(w.manager, { projectCode: w.B.code, includeDone: true }, ON))).toContain(w.B.task)
      expect((await tk.taskDetail(w.memberB, w.B.task))?.task.id).toBe(w.B.task)
    }
    await run("UPDATE projects SET status = 'paused' WHERE id = ?", w.B.id)
    expect(ids(await tk.listTasks(w.manager, { includeDone: true }, ON))).toEqual(before)
    await run("UPDATE projects SET status = 'active' WHERE id = ?", w.B.id)
  })

  it('an archived Project hides its tasks from everyone: no list, no task opens, no new-task choices, until it is restored', async () => {
    const everyone = [w.admin, w.manager, w.memberB]
    const open = async (who: User) => ({
      listed: ids(await tk.listTasks(who, { projectCode: w.B.code, includeDone: true }, ON)).includes(w.B.task),
      detail: (await tk.taskDetail(who, w.B.task))?.task.id ?? null,
      form: (await tk.taskFormOptions(who, w.B.code, ON))?.project.code ?? null,
    })
    for (const who of everyone) expect(await open(who), who.name).toEqual({ listed: true, detail: w.B.task, form: w.B.code })
    await run('UPDATE projects SET archived_at = ? WHERE id = ?', AT, w.B.id)
    try {
      for (const who of everyone) expect(await open(who), who.name).toEqual({ listed: false, detail: null, form: null })
      // A task of another Project still opens, and that Project still takes a new task.
      expect((await tk.taskDetail(w.manager, w.A.task))?.task.id).toBe(w.A.task)
      expect((await tk.taskFormOptions(w.manager, w.A.code, ON))?.project.code).toBe(w.A.code)
    } finally {
      await run('UPDATE projects SET archived_at = NULL WHERE id = ?', w.B.id)
    }
    for (const who of everyone) expect(await open(who), who.name).toEqual({ listed: true, detail: w.B.task, form: w.B.code })
  })
})

describe("a Member's limits", () => {
  let managers: string // a task of the manager's on Project A
  let mine: string // memberA's own task on A
  beforeAll(async () => {
    managers = await make({ title: 'Manager task on A', assigneeId: w.manager.id })
    mine = w.A.task
  })

  it('a task for someone else under a subtask: "You cannot do that." before the parent’s own sentences', async () => {
    const sub = await make({ title: 'A subtask to nest under', parentId: managers })
    expect(await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'For Meera', parentId: sub, assigneeId: w.manager.id })).toEqual(DENIED)
    expect(await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'Not there', parentId: 'nope', assigneeId: w.manager.id })).toEqual(MISSING)
    // Allowed to make it, the parent's own sentence is the answer.
    expect(await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'Mine, too deep', parentId: sub, assigneeId: w.memberA.id })).toEqual({
      ok: false,
      error: 'A subtask cannot have subtasks.',
    })
  })

  it('reads: never a row of Project B, under any filter, through any field', async () => {
    const filters: Parameters<typeof tk.listTasks>[1][] = [
      {}, { includeDone: true }, { archived: true }, { projectCode: w.B.code }, { category: 'website' }, { who: w.memberB.id },
      { who: 'none' }, { who: 'me' }, { state: 'todo' }, { priority: 'low' }, { due: 'overdue' }, { due: 'none' },
      { due: 'later' }, { q: 'website' }, { q: 'Kaveri' }, { deliverableId: w.B.deliverable },
    ]
    for (const f of filters) {
      const rows = await tk.listTasks(w.memberA, f, ON)
      expect(rows.filter((r) => r.project_id !== w.A.id), JSON.stringify(f)).toEqual([])
    }
    expect(ids(await tk.listTasks(w.memberA, { who: 'me' }, ON))).toContain(mine)
    expect(await tk.taskDetail(w.memberA, w.B.task)).toBeNull()
    expect(await tk.taskDetail(w.memberA, 'nope')).toBeNull()
    for (const nobody of [w.outsider, w.inactive, w.clientLevel]) {
      expect(await tk.listTasks(nobody, {}, ON)).toEqual([])
      expect(await tk.taskDetail(nobody, mine)).toBeNull()
    }

    // A "blocked by" across Projects cannot be made, but if one existed it would not show the other Project's task.
    await put('task_blocks', { task_id: mine, blocked_by_id: w.B.task })
    expect((await tk.taskDetail(w.memberA, mine))!.blockedBy).toEqual([])
    expect((await tk.taskDetail(w.memberB, w.B.task))!.blocks).toEqual([])
    expect((await tk.taskDetail(w.manager, mine))!.blockedBy.map((r) => r.id)).toEqual([w.B.task])
    await run('DELETE FROM task_blocks WHERE task_id = ? AND blocked_by_id = ?', mine, w.B.task)

    // Comments and subtasks of B's task stay with B's task.
    await tk.addComment(w.manager, w.B.task, 'Secret website note')
    await make({ workstreamId: w.B.workstream, title: 'B subtask', parentId: w.B.task, assigneeId: w.memberB.id })
    expect((await tk.listTasks(w.memberA, { q: 'B subtask' }, ON))).toEqual([])
    expect((await tk.listTasks(w.memberA, { q: 'Secret' }, ON))).toEqual([])

    const d = (await tk.taskDetail(w.memberA, managers))!
    expect(d.can).toEqual({ edit: false, assign: false, state: false, comment: true, subtask: false, checklist: false })
    expect((await tk.taskDetail(w.memberA, mine))!.can).toEqual({ edit: true, assign: false, state: true, comment: true, subtask: true, checklist: true })
    const own = (await tk.listTasks(w.memberA, {}, ON)).find((r) => r.id === mine)!
    expect(own.can).toEqual({ edit: true, state: true })
  })

  it('createTask: for themselves on A only', async () => {
    const self = await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'My own task', assigneeId: w.memberA.id })
    expect(self.ok).toBe(true)
    if (self.ok) expect((await taskRow(self.data.id))!.created_by).toBe(w.memberA.id)
    expect(await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'For Bela', assigneeId: w.memberB.id })).toEqual(DENIED)
    expect(await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'For nobody' })).toEqual(DENIED)
    expect(await tk.createTask(w.memberA, { workstreamId: w.B.workstream, title: 'On B', assigneeId: w.memberA.id })).toEqual(MISSING)
    // Under their own task, unassigned: theirs. Under the manager's task, only for themselves.
    expect((await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'Step one', parentId: mine })).ok).toBe(true)
    expect(await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'Step for Bela', parentId: mine, assigneeId: w.memberB.id })).toEqual(DENIED)
    expect(await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'Unowned step', parentId: managers })).toEqual(DENIED)
    expect(await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'B parent', parentId: w.B.task, assigneeId: w.memberA.id })).toEqual(MISSING)
    expect(await tk.createTask(w.outsider, { workstreamId: w.A.workstream, title: 'Outsider', assigneeId: w.outsider.id })).toEqual(MISSING)
    expect(await tk.createTask(w.inactive, { workstreamId: w.A.workstream, title: 'Inactive', assigneeId: w.inactive.id })).toEqual(MISSING)
  })

  it('updateTask: their own task changes, never the assignee; nobody else\'s', async () => {
    expect(await tk.updateTask(w.memberA, mine, { dueOn: '2027-03-18' })).toEqual(OK)
    expect((await taskRow(mine))!.due_on).toBe('2027-03-18')
    expect((await tk.updateTask(w.memberA, mine, { assigneeId: w.memberB.id } as never)).ok).toBe(false)
    expect((await taskRow(mine))!.assignee_id).toBe(w.memberA.id)
    expect(await tk.updateTask(w.memberA, managers, { title: 'Taken over' })).toEqual(DENIED)
    expect(await tk.updateTask(w.memberA, w.B.task, { title: 'Taken over' })).toEqual(MISSING)
    expect(await tk.updateTask(w.outsider, mine, { title: 'Taken over' })).toEqual(MISSING)
    // A task they made but that now belongs to someone else is no longer theirs.
    const made = await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'Made then moved', assigneeId: w.memberA.id })
    if (!made.ok) throw new Error(made.error)
    expect(await tk.assignTask(w.manager, made.data.id, w.manager.id)).toEqual(OK)
    expect(await tk.updateTask(w.memberA, made.data.id, { title: 'Still mine?' })).toEqual(DENIED)
  })

  it('setTaskState and assignTask', async () => {
    expect(await tk.setTaskState(w.memberA, mine, 'in_progress')).toEqual(OK)
    expect(await tk.setTaskState(w.memberA, managers, 'done')).toEqual(DENIED)
    expect(await tk.setTaskState(w.memberA, w.B.task, 'done')).toEqual(MISSING)
    expect(await tk.setTaskState(w.outsider, mine, 'done')).toEqual(MISSING)
    expect(await tk.assignTask(w.memberA, mine, w.memberA.id)).toEqual(DENIED)
    expect(await tk.assignTask(w.memberA, mine, w.memberB.id)).toEqual(DENIED)
    expect(await tk.assignTask(w.memberA, managers, w.memberA.id)).toEqual(DENIED)
    expect(await tk.assignTask(w.memberA, w.B.task, w.memberA.id)).toEqual(MISSING)
    expect(await tk.assignTask(w.outsider, mine, w.outsider.id)).toEqual(MISSING)
    expect((await taskRow(mine))!.assignee_id).toBe(w.memberA.id)
  })

  it('comments: on any task of A; their own only to edit; never on B', async () => {
    const onTheirs = await tk.addComment(w.memberA, managers, 'I can help here.')
    expect(onTheirs.ok).toBe(true)
    expect((await tk.addComment(w.memberA, mine, 'Started.')).ok).toBe(true)
    expect(await tk.addComment(w.memberA, w.B.task, 'Hello B')).toEqual(MISSING)
    expect(await tk.addComment(w.outsider, mine, 'Hello')).toEqual(MISSING)
    const mgr = await tk.addComment(w.manager, mine, 'Thanks.')
    if (!onTheirs.ok || !mgr.ok) throw new Error('comments')
    expect(await tk.editComment(w.memberA, onTheirs.data.id, 'I can help with this.')).toEqual(OK)
    expect(await tk.editComment(w.memberA, mgr.data.id, 'Changed')).toEqual(DENIED)
    expect(await tk.archiveComment(w.memberA, mgr.data.id)).toEqual(DENIED)
    expect(await tk.editComment(w.outsider, onTheirs.data.id, 'x')).toEqual(MISSING)
    const bComment = await tk.addComment(w.memberB, w.B.task, 'On B only')
    if (!bComment.ok) throw new Error(bComment.error)
    expect(await tk.editComment(w.memberA, bComment.data.id, 'x')).toEqual(MISSING)
    expect(await tk.archiveComment(w.memberA, bComment.data.id)).toEqual(MISSING)
    expect(await tk.archiveComment(w.manager, onTheirs.data.id)).toEqual(OK)
    expect(await tk.editComment(w.memberA, onTheirs.data.id, 'Gone')).toEqual(MISSING)
    expect((await tk.taskDetail(w.memberA, mine))!.comments.map((c) => c.author_name)).toEqual(['Arjun Member', 'Meera Manager'])
  })

  it('checklists: their own task only', async () => {
    const item = await tk.addChecklistItem(w.memberA, mine, 'Collect five references')
    if (!item.ok) throw new Error(item.error)
    expect(await tk.toggleChecklistItem(w.memberA, item.data.id, true)).toEqual(OK)
    expect(await tk.removeChecklistItem(w.memberA, item.data.id)).toEqual(OK)
    const theirs = await tk.addChecklistItem(w.manager, managers, 'Manager item')
    if (!theirs.ok) throw new Error(theirs.error)
    expect(await tk.addChecklistItem(w.memberA, managers, 'Mine now')).toEqual(DENIED)
    expect(await tk.toggleChecklistItem(w.memberA, theirs.data.id, true)).toEqual(DENIED)
    expect(await tk.removeChecklistItem(w.memberA, theirs.data.id)).toEqual(DENIED)
    const bItem = await tk.addChecklistItem(w.manager, w.B.task, 'B item')
    if (!bItem.ok) throw new Error(bItem.error)
    expect(await tk.addChecklistItem(w.memberA, w.B.task, 'x')).toEqual(MISSING)
    expect(await tk.toggleChecklistItem(w.memberA, bItem.data.id, true)).toEqual(MISSING)
    expect(await tk.removeChecklistItem(w.memberA, bItem.data.id)).toEqual(MISSING)
    expect(await tk.addChecklistItem(w.outsider, mine, 'x')).toEqual(MISSING)
    expect(await tk.toggleChecklistItem(w.outsider, theirs.data.id, true)).toEqual(MISSING)
  })

  it('blocked by, archive and restore: their own task only', async () => {
    expect(await tk.addBlockedBy(w.memberA, mine, managers)).toEqual(OK)
    expect(await tk.addBlockedBy(w.memberA, managers, mine)).toEqual(DENIED)
    expect(await tk.addBlockedBy(w.memberA, mine, w.B.task)).toEqual(MISSING)
    expect(await tk.addBlockedBy(w.outsider, mine, managers)).toEqual(MISSING)
    expect(await tk.removeBlockedBy(w.memberA, managers, mine)).toEqual(DENIED)
    expect(await tk.removeBlockedBy(w.memberA, w.B.task, mine)).toEqual(MISSING)
    expect(await tk.removeBlockedBy(w.memberA, mine, managers)).toEqual(OK)

    const t = await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'Short-lived', assigneeId: w.memberA.id })
    if (!t.ok) throw new Error(t.error)
    expect(await tk.archiveTask(w.memberA, t.data.id)).toEqual(OK)
    expect(await tk.restoreTask(w.memberA, t.data.id)).toEqual(OK)
    expect(await tk.archiveTask(w.memberA, managers)).toEqual(DENIED)
    expect(await tk.restoreTask(w.memberA, managers)).toEqual(DENIED)
    expect(await tk.archiveTask(w.memberA, w.B.task)).toEqual(MISSING)
    expect(await tk.restoreTask(w.memberA, w.B.task)).toEqual(MISSING)
    expect(await tk.archiveTask(w.outsider, mine)).toEqual(MISSING)
  })

  it('a Member on no Project gets "not found" from every operation', async () => {
    const o: User = w.outsider
    const item = await get<{ id: string }>('SELECT id FROM task_checklist LIMIT 1')
    const comment = await get<{ id: string }>('SELECT id FROM task_comments WHERE archived_at IS NULL LIMIT 1')
    for (const r of [
      await tk.createTask(o, { workstreamId: w.A.workstream, title: 'x', assigneeId: o.id }),
      await tk.updateTask(o, mine, { title: 'x' }),
      await tk.assignTask(o, mine, o.id),
      await tk.setTaskState(o, mine, 'done'),
      await tk.archiveTask(o, mine),
      await tk.restoreTask(o, mine),
      await tk.addBlockedBy(o, mine, managers),
      await tk.removeBlockedBy(o, mine, managers),
      await tk.addComment(o, mine, 'x'),
      await tk.editComment(o, comment!.id, 'x'),
      await tk.archiveComment(o, comment!.id),
      await tk.addChecklistItem(o, mine, 'x'),
      await tk.toggleChecklistItem(o, item!.id, true),
      await tk.removeChecklistItem(o, item!.id),
    ]) {
      expect(r).toEqual(MISSING)
    }
  })
})

describe('wrong-shaped arguments', () => {
  it('answers not found, and throws nothing, for an id that is not a string', async () => {
    // What a tampered call to a server action can send where an id belongs (none at all arrives as undefined).
    const shapes: unknown[] = [undefined, null, 5, {}, [], 'x'.repeat(5000)]
    const me = w.manager
    const calls: [string, (bad: string) => Promise<unknown>][] = [
      ['createTask', (bad) => tk.createTask(me, { workstreamId: bad, title: 'A task' })],
      ['updateTask', (bad) => tk.updateTask(me, bad, { title: 'Renamed' })],
      ['assignTask', (bad) => tk.assignTask(me, bad, null)],
      ['setTaskState', (bad) => tk.setTaskState(me, bad, 'in_progress')],
      ['archiveTask', (bad) => tk.archiveTask(me, bad)],
      ['restoreTask', (bad) => tk.restoreTask(me, bad)],
      ['addBlockedBy, the task', (bad) => tk.addBlockedBy(me, bad, w.A.task)],
      ['addBlockedBy, the one it waits for', (bad) => tk.addBlockedBy(me, w.A.task, bad)],
      ['removeBlockedBy, the task', (bad) => tk.removeBlockedBy(me, bad, w.A.task)],
      ['removeBlockedBy, the one it waits for', (bad) => tk.removeBlockedBy(me, w.A.task, bad)],
      ['addComment', (bad) => tk.addComment(me, bad, 'A comment')],
      ['editComment', (bad) => tk.editComment(me, bad, 'A comment')],
      ['archiveComment', (bad) => tk.archiveComment(me, bad)],
      ['addChecklistItem', (bad) => tk.addChecklistItem(me, bad, 'An item')],
      ['toggleChecklistItem', (bad) => tk.toggleChecklistItem(me, bad, true)],
      ['removeChecklistItem', (bad) => tk.removeChecklistItem(me, bad)],
    ]
    for (const [name, call] of calls) {
      for (const bad of shapes) expect(await call(bad as string), `${name}(${JSON.stringify(bad)?.slice(0, 12)})`).toEqual({ ok: false, error: 'That was not found.' })
    }
  })

  it('a NUL character in a text becomes U+FFFD before it reaches the database, and an id with one names no task', async () => {
    const said = await tk.addComment(w.memberA, w.A.task, 'x\u0000y')
    if (!said.ok) throw new Error(said.error)
    expect(await get('SELECT body FROM task_comments WHERE id = ?', said.data.id)).toEqual({ body: 'x\uFFFDy' })
    expect(await tk.archiveTask(w.manager, '\u0000')).toEqual(MISSING)
    expect(await tk.archiveTask(w.manager, `${w.A.task}\u0000`)).toEqual(MISSING)
    expect((await taskRow(w.A.task))!.archived_at).toBeNull()
  })
})

describe('Wave 14', () => {
  it('T1: the parent’s assignee moves an unassigned subtask; another Member on the Project may not; an assigned one is its assignee’s', async () => {
    const parent = w.A.task // memberA's
    const made = await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'Subtask to tick', parentId: parent })
    if (!made.ok) throw new Error(made.error)
    const sub = made.data.id
    const line = async (who: User) => (await tk.taskDetail(who, parent))!.subtasks.find((s) => s.id === sub)!
    expect((await line(w.memberA)).can_state).toBe(true)
    expect((await tk.taskDetail(w.memberA, sub))!.can.state).toBe(true)
    await put('project_members', { project_id: w.A.id, user_id: w.memberB.id, added_by: w.manager.id, added_at: AT })
    try {
      expect((await line(w.memberB)).can_state).toBe(false)
      expect(await tk.setTaskState(w.memberB, sub, 'done')).toEqual(DENIED)
      expect(await tk.setTaskState(w.memberA, sub, 'done')).toEqual(OK)
      expect((await taskRow(sub))!.state).toBe('done')
      // Given to memberB, it is memberB's to move, not the parent's assignee's.
      expect(await tk.assignTask(w.manager, sub, w.memberB.id)).toEqual(OK)
      expect(await tk.setTaskState(w.memberA, sub, 'todo')).toEqual(DENIED)
      expect((await line(w.memberA)).can_state).toBe(false)
      expect(await tk.setTaskState(w.memberB, sub, 'todo')).toEqual(OK)
    } finally {
      await tk.archiveTask(w.manager, sub)
      await run('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', w.A.id, w.memberB.id)
    }
  })

  it('T2: a Member’s new task or edit that sets "Repeats every cycle" on is refused; a Manager’s is not', async () => {
    const base = { workstreamId: w.A.workstream, assigneeId: w.memberA.id }
    expect(await tk.createTask(w.memberA, { ...base, title: 'Repeat me', recurring: true })).toEqual(DENIED)
    expect(await count("tasks WHERE title = 'Repeat me'")).toBe(0)
    const mine = await tk.createTask(w.memberA, { ...base, title: 'Once only', recurring: false })
    if (!mine.ok) throw new Error(mine.error)
    expect(await tk.updateTask(w.memberA, mine.data.id, { recurring: true })).toEqual(DENIED)
    expect((await taskRow(mine.data.id))!.recurring).toBe(0)
    expect(await tk.updateTask(w.manager, mine.data.id, { recurring: true })).toEqual(OK)
    expect((await taskRow(mine.data.id))!.recurring).toBe(1)
    // Turning it off, or a change that leaves it alone, is still the Member's to make.
    expect(await tk.updateTask(w.memberA, mine.data.id, { title: 'Once only, renamed' })).toEqual(OK)
    expect(await tk.updateTask(w.memberA, mine.data.id, { recurring: false })).toEqual(OK)
    expect((await taskRow(mine.data.id))!.recurring).toBe(0)
  })

  it('T4: the detail carries the task’s history, newest first: the assignment, the date change and the move', async () => {
    const t = await make({ title: 'With a history', dueOn: '2027-03-12' })
    expect(await tk.assignTask(w.manager, t, w.memberA.id)).toEqual(OK)
    expect(await tk.updateTask(w.manager, t, { dueOn: '2027-03-15' })).toEqual(OK)
    expect(await tk.setTaskState(w.memberA, t, 'in_progress')).toEqual(OK)
    // A Member who may open the task reads it too, though a move is kind `other`.
    const h = (await tk.taskDetail(w.memberA, t))!.history
    expect(h.map((r) => ({ who: r.user_name, what: r.what, from: r.old_value, to: r.new_value, kind: r.kind }))).toEqual([
      { who: 'Arjun Member', what: 'Moved a task', from: 'To do', to: 'In progress', kind: 'other' },
      { who: 'Meera Manager', what: 'Changed the due date', from: '2027-03-12', to: '2027-03-15', kind: 'dates' },
      { who: 'Meera Manager', what: 'Assigned the task', from: null, to: 'Arjun Member', kind: 'assignment' },
    ])
    expect(h.every((r) => !!r.at && r.subject_id === t && r.subject_name === 'With a history')).toBe(true)
    expect(await get("SELECT detail, subject_type FROM activity WHERE what = 'Moved a task' AND subject_id = ?", t)).toEqual({ detail: 'With a history', subject_type: 'task' })
    // The Dashboard's feed still leaves a task's move out (housekeeping, as it was); the Project's feed shows it to Admin.
    const { recentActivity } = await import('@/lib/activity')
    expect((await recentActivity(w.admin, { limit: 200, withoutHousekeeping: true })).some((r) => r.subject_id === t && r.what === 'Moved a task')).toBe(false)
    expect((await recentActivity(w.admin, { projectId: w.A.id, limit: 200 })).some((r) => r.subject_id === t && r.what === 'Moved a task')).toBe(true)
  })

  it('T5c: taskDetail gives the task’s Department, kept from its Template task; none for a task made by hand', async () => {
    const t = await make({ title: 'From a Template' })
    expect((await tk.taskDetail(w.manager, t))!.task.department).toBeNull()
    await run("UPDATE tasks SET department = 'development' WHERE id = ?", t)
    expect((await tk.taskDetail(w.memberA, t))!.task.department).toBe('development')
  })

  it('T6b: a task added to a Retainer in a month with no Cycle goes into the Cycle the page treats as current', async () => {
    const r = await put('workstreams', { id: newId(), project_id: w.A.id, category: 'campaigns', kind: 'retainer', retainer_status: 'running', created_at: AT })
    const march = await put('cycles', { id: newId(), workstream_id: r, month: '2027-03', starts_on: '2027-03-01', ends_on: '2027-03-31', made_by: 'job', created_at: AT })
    try {
      const t = await make({ workstreamId: r, title: 'Added in May' }, '2027-05-10')
      expect((await taskRow(t))!.cycle_id).toBe(march)
      const opts = (await tk.taskFormOptions(w.manager, w.A.code, '2027-05-10'))!
      expect(opts.workstreams.find((x) => x.id === r)!.cycle_id).toBe(march)
    } finally {
      await run('UPDATE workstreams SET archived_at = ? WHERE id = ?', AT, r)
    }
  })

  it('T6c: two opposite "blocked by" links added at the same moment never make a loop (twenty rounds)', async () => {
    const bad: number[] = []
    for (let i = 0; i < 20; i++) {
      const x = await make({ title: `Race X ${i}` })
      const y = await make({ title: `Race Y ${i}` })
      const answers = await Promise.all([tk.addBlockedBy(w.manager, x, y), tk.addBlockedBy(w.manager, y, x)])
      const links = await count('task_blocks WHERE (task_id = ? AND blocked_by_id = ?) OR (task_id = ? AND blocked_by_id = ?)', x, y, y, x)
      if (links !== 1 || answers.filter((a) => a.ok).length !== 1) bad.push(i)
    }
    expect(bad, 'the rounds that made a loop').toEqual([])
  })
})
