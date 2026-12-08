// lib/retainers.ts and lib/jobs/cycles.ts on the test world: pausing and ending a Retainer, the nightly job's dates
// (five days before the month, catching up a missed month), what it skips, and the copy rules into a new Cycle.
// makeDueCycles walks every Retainer in the database, so each date check first leaves only its own Retainer showing.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'
import type { World } from './helpers/world'

// lib/retainers.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_uretainers')
const rt = await import('@/lib/retainers')
const { makeDueCycles } = await import('@/lib/jobs/cycles')
const ws = await import('@/lib/workstreams')
const { all, get, newId, run } = await import('@/lib/db')
const { makeWorld, setTemplate } = await import('./helpers/world')

const DENIED = { ok: false, error: 'You cannot do that.' }
const MISSING = { ok: false, error: 'That was not found.' }
const OK = { ok: true, data: null }
const ENDED = { ok: false, error: 'This retainer has ended.' }
const AT = '2026-11-02T04:30:00.000Z'
const STAGES = { stages: [{ name: 'Plan' }, { name: 'Create' }, { name: 'Publish' }], tasks: [], deliverables: [], milestones: [] }

let w: World
/** The main Retainer: its only Cycle is 2027-01 until the job runs. */
let social: string
let jan: string
let stages: string[]

const madeId = (r: { ok: boolean; data?: unknown }) => {
  if (!r.ok) throw new Error(JSON.stringify(r))
  return (r.data as { id: string }).id
}
const retainer = async (projectId: string, category: Parameters<typeof ws.addWorkstream>[2]['category'], startOn: string) =>
  madeId(await ws.addWorkstream(w.manager, projectId, { category, kind: 'retainer', startOn }, '2026-12-07'))
const months = async (id: string) => (await all<{ month: string }>('SELECT month FROM cycles WHERE workstream_id = ? ORDER BY month', id)).map((c) => c.month)
const cycleOf = async (id: string, month: string) => (await get<{ id: string; stage_id: string; made_by: string }>('SELECT id, stage_id, made_by FROM cycles WHERE workstream_id = ? AND month = ?', id, month))!

/** Hides every Retainer but `id`, so makeDueCycles counts only that one. */
async function solo(id: string): Promise<void> {
  await run("UPDATE workstreams SET archived_at = ? WHERE kind = 'retainer' AND id <> ?", AT, id)
  await run('UPDATE workstreams SET archived_at = NULL WHERE id = ?', id)
}

const task = (fields: Record<string, string | number | null>) =>
  put('tasks', {
    id: newId(), project_id: w.A.id, workstream_id: social, cycle_id: jan, stage_id: stages[1], recurring: 1, created_by: w.manager.id, created_at: AT,
    ...fields,
  })

beforeAll(async () => {
  w = await makeWorld()
  for (const category of ['social_media', 'performance_marketing', 'brand_experience', 'campaigns', 'website'] as const) {
    await setTemplate(category, { category, defaultKind: 'retainer', ...STAGES })
  }
  social = await retainer(w.A.id, 'social_media', '2027-01-04')
  jan = (await cycleOf(social, '2027-01')).id
  stages = (await all<{ id: string }>('SELECT id FROM workstream_stages WHERE workstream_id = ? ORDER BY sort', social)).map((s) => s.id)
  // January has moved on to Create, and Plan is now skipped: the next Cycle starts at Create, the first live Stage.
  await run('UPDATE cycles SET stage_id = ? WHERE id = ?', stages[1], jan)
  await run('UPDATE workstream_stages SET skipped = 1 WHERE id = ?', stages[0])
})
afterAll(async () => {
  await temp.done()
})

describe('pause, resume and end', () => {
  it('needs workstream.edit; a hidden Retainer is not found; a Fixed-scope Workstream is not a retainer', async () => {
    expect(await rt.pauseRetainer(w.memberA, social)).toEqual(DENIED)
    expect(await rt.endRetainer(w.memberA, social, '2027-01-10')).toEqual(DENIED)
    expect(await rt.startNextCycle(w.memberA, social, '2027-01-10')).toEqual(DENIED)
    expect(await rt.pauseRetainer(w.memberB, social)).toEqual(MISSING)
    expect(await rt.pauseRetainer(w.manager, 'nope')).toEqual(MISSING)
    expect(await rt.pauseRetainer(w.manager, w.A.workstream)).toEqual({ ok: false, error: 'That is not a retainer.' })
  })

  it('pause and resume set the status, each with a status record', async () => {
    expect(await rt.pauseRetainer(w.manager, social)).toEqual(OK)
    expect(await get('SELECT retainer_status FROM workstreams WHERE id = ?', social)).toEqual({ retainer_status: 'paused' })
    expect(await rt.pauseRetainer(w.manager, social)).toEqual(OK)
    expect(await rt.resumeRetainer(w.manager, social)).toEqual(OK)
    expect(await get('SELECT retainer_status FROM workstreams WHERE id = ?', social)).toEqual({ retainer_status: 'running' })
    expect(
      await all("SELECT old_value, new_value FROM activity WHERE subject_id = ? AND kind = 'status' ORDER BY at, id", social),
    ).toEqual(expect.arrayContaining([{ old_value: 'Running', new_value: 'Paused' }, { old_value: 'Paused', new_value: 'Running' }]))
    expect(await get("SELECT count(*)::int AS n FROM activity WHERE subject_id = ? AND kind = 'status' AND new_value = 'Paused'", social)).toEqual({ n: 1 })
  })

  it('an ended Retainer keeps its end date and cannot be resumed, paused or started again', async () => {
    const ended = await retainer(w.A.id, 'campaigns', '2027-01-04')
    expect(await rt.endRetainer(w.manager, ended, '2027-01-15')).toEqual(OK)
    expect(await get('SELECT retainer_status, retainer_ended_on FROM workstreams WHERE id = ?', ended)).toEqual({ retainer_status: 'ended', retainer_ended_on: '2027-01-15' })
    expect(await get("SELECT old_value, new_value FROM activity WHERE subject_id = ? AND kind = 'status' AND new_value = 'Ended'", ended)).toEqual({ old_value: 'Running', new_value: 'Ended' })
    expect(await rt.resumeRetainer(w.manager, ended)).toEqual(ENDED)
    expect(await rt.pauseRetainer(w.manager, ended)).toEqual(ENDED)
    expect(await rt.startNextCycle(w.manager, ended, '2027-01-20')).toEqual(ENDED)
    expect(await rt.endRetainer(w.manager, ended, '2027-01-20')).toEqual(OK)
    expect(await get('SELECT retainer_ended_on FROM workstreams WHERE id = ?', ended)).toEqual({ retainer_ended_on: '2027-01-15' })
    // The job leaves it alone.
    await solo(ended)
    expect(await makeDueCycles('2027-01-27')).toEqual({ made: 0 })
    expect(await months(ended)).toEqual(['2027-01'])
  })
})

describe('makeDueCycles: when', () => {
  it('five days before the month, once; the month after a gap; nothing in between', async () => {
    // January's repeating items, copied into February below.
    const memberTask = await task({ title: 'Content calendar', due_rule: 'day:30', assignee_id: w.memberA.id, priority: 'high', estimate_hours: 3.5, description: 'Thirty posts' })
    await put('task_checklist', { id: newId(), task_id: memberTask, text: 'Draft', done: 1, sort: 0, done_by: w.memberA.id, done_at: AT })
    await put('task_checklist', { id: newId(), task_id: memberTask, text: 'Check', done: 0, sort: 1 })
    await put('task_comments', { id: newId(), task_id: memberTask, author_id: w.manager.id, body: 'Not copied', created_at: AT })
    await task({ title: 'Next month brief', due_rule: 'before:5', assignee_id: w.manager.id })
    await task({ title: 'Monthly report', due_rule: 'next:3' })
    await task({ title: 'Month-end review', due_on: '2027-01-31' })
    await task({ title: 'Early check', due_on: '2027-01-05', state: 'done', done_at: AT })
    await task({ title: 'One-off shoot', recurring: 0, due_on: '2027-01-12' })
    await task({ title: 'Dropped task', archived_at: AT })
    const parent = await task({ title: 'Reel', due_on: '2027-01-20', department: 'creative' })
    await task({ title: 'Reel: edit', parent_id: parent, recurring: 0, due_on: '2027-01-18', department: 'marketing' })
    await task({ title: 'Reel: archived step', parent_id: parent, archived_at: AT })
    await task({ title: 'Left by Ivan', assignee_id: w.inactive.id })
    const posts = await put('deliverables', {
      id: newId(), workstream_id: social, cycle_id: jan, stage_id: stages[1], name: 'Monthly posts', owner_id: w.memberA.id, state: 'approved',
      rounds_agreed: 3, rounds_used: 2, recurring: 1, due_on: '2027-01-28', created_by: w.manager.id, created_at: AT,
    })
    await put('deliverables', { id: newId(), workstream_id: social, cycle_id: jan, name: 'Launch film', recurring: 0, created_by: w.manager.id, created_at: AT })
    await put('deliverables', { id: newId(), workstream_id: social, cycle_id: jan, name: 'Monthly report deck', owner_id: w.inactive.id, recurring: 1, created_by: w.manager.id, created_at: AT })
    await task({ title: 'Design the posts', deliverable_id: posts })
    await put('milestones', { id: newId(), workstream_id: social, cycle_id: jan, stage_id: stages[2], name: 'Posts approved', due_on: '2027-01-25', done_on: '2027-01-24', recurring: 1, created_by: w.manager.id, created_at: AT })
    await put('milestones', { id: newId(), workstream_id: social, cycle_id: jan, name: 'Kick-off', recurring: 0, created_by: w.manager.id, created_at: AT })

    await solo(social)
    expect(await makeDueCycles('2027-01-26')).toEqual({ made: 0 })
    expect(await months(social)).toEqual(['2027-01'])
    expect(await makeDueCycles('2027-01-27')).toEqual({ made: 1 })
    expect(await months(social)).toEqual(['2027-01', '2027-02'])
    expect((await cycleOf(social, '2027-02')).made_by).toBe('job')
    expect(await makeDueCycles('2027-01-27')).toEqual({ made: 0 })
    expect(await makeDueCycles('2027-02-23')).toEqual({ made: 0 })
    expect(await months(social)).toEqual(['2027-01', '2027-02'])
  })

  it('a Retainer whose only Cycle is December gets January on 27 December', async () => {
    const dec = await retainer(w.A.id, 'performance_marketing', '2026-12-01')
    await solo(dec)
    expect(await makeDueCycles('2026-12-26')).toEqual({ made: 0 })
    expect(await makeDueCycles('2026-12-27')).toEqual({ made: 1 })
    expect(await months(dec)).toEqual(['2026-12', '2027-01'])
  })

  it('a paused Retainer, a Retainer on a Paused Project and an archived one make nothing', async () => {
    const paused = await retainer(w.A.id, 'brand_experience', '2027-01-04')
    await solo(paused)
    expect(await rt.pauseRetainer(w.manager, paused)).toEqual(OK)
    expect(await makeDueCycles('2027-01-27')).toEqual({ made: 0 })
    expect(await months(paused)).toEqual(['2027-01'])

    const onB = await retainer(w.B.id, 'social_media', '2027-01-04')
    await run("UPDATE projects SET status = 'paused' WHERE id = ?", w.B.id)
    await solo(onB)
    expect(await makeDueCycles('2027-01-27')).toEqual({ made: 0 })
    expect(await months(onB)).toEqual(['2027-01'])
    await run("UPDATE projects SET status = 'active' WHERE id = ?", w.B.id)

    const archived = await retainer(w.A.id, 'website', '2027-01-04')
    await solo(archived)
    expect(await ws.archiveWorkstream(w.manager, archived)).toEqual(OK)
    expect(await makeDueCycles('2027-01-27')).toEqual({ made: 0 })
    expect(await months(archived)).toEqual(['2027-01'])
  })
})

describe('makeDueCycles: the copy into 2027-02', () => {
  type Copy = { id: string; title: string; parent_id: string | null; assignee_id: string | null; state: string; priority: string; estimate_hours: string | null; due_on: string | null; due_rule: string | null; deliverable_id: string | null; stage_id: string | null; description: string | null; recurring: number }
  let feb: { id: string; stage_id: string }
  let copies: Copy[]
  const by = (title: string) => copies.find((t) => t.title === title)

  beforeAll(async () => {
    feb = await cycleOf(social, '2027-02')
    copies = await all<Copy>(
      `SELECT id, title, parent_id, assignee_id, state, priority, estimate_hours::text AS estimate_hours, due_on, due_rule, deliverable_id,
              stage_id, description, recurring FROM tasks WHERE cycle_id = ? ORDER BY title`,
      feb.id,
    )
  })

  it('dates: rules from the new month, the rest at the same offset, capped at its last day', () => {
    expect(by('Content calendar')?.due_on).toBe('2027-02-28')
    expect(by('Next month brief')?.due_on).toBe('2027-01-27')
    expect(by('Monthly report')?.due_on).toBe('2027-03-03')
    expect(by('Month-end review')?.due_on).toBe('2027-02-28')
    expect(by('Early check')?.due_on).toBe('2027-02-05')
    expect(by('Reel')?.due_on).toBe('2027-02-20')
  })

  it('which tasks: repeating, unarchived ones and their subtasks; each starts To do', () => {
    expect(copies.map((t) => t.title)).toEqual([
      'Content calendar', 'Design the posts', 'Early check', 'Left by Ivan', 'Month-end review', 'Monthly report', 'Next month brief', 'Reel', 'Reel: edit',
    ])
    expect(copies.every((t) => t.state === 'todo')).toBe(true)
    expect(by('Reel: edit')?.parent_id).toBe(by('Reel')?.id)
    expect(by('Reel: edit')?.due_on).toBe('2027-02-18')
    expect(by('Content calendar')).toMatchObject({ priority: 'high', estimate_hours: '3.50', description: 'Thirty posts', due_rule: 'day:30', recurring: 1, stage_id: stages[1] })
  })

  it('Departments: a repeating task and its subtask keep theirs; a task with none has none (W14-T5c)', async () => {
    const dept = async (title: string) => (await get<{ department: string | null }>('SELECT department FROM tasks WHERE cycle_id = ? AND title = ?', feb.id, title))!.department
    expect(await dept('Reel')).toBe('creative')
    expect(await dept('Reel: edit')).toBe('marketing')
    expect(await dept('Content calendar')).toBeNull()
  })

  it('assignees: kept when active, else none', () => {
    expect(by('Content calendar')?.assignee_id).toBe(w.memberA.id)
    expect(by('Next month brief')?.assignee_id).toBe(w.manager.id)
    expect(by('Left by Ivan')?.assignee_id).toBeNull()
  })

  it('checklists arrive unticked; comments do not come', async () => {
    const id = by('Content calendar')!.id
    expect(await all('SELECT text, done, done_by FROM task_checklist WHERE task_id = ? ORDER BY sort', id)).toEqual([
      { text: 'Draft', done: 0, done_by: null },
      { text: 'Check', done: 0, done_by: null },
    ])
    expect(await get('SELECT count(*)::int AS n FROM task_comments WHERE task_id = ?', id)).toEqual({ n: 0 })
  })

  it('a repeating Deliverable is copied fresh, and its task points at the copy', async () => {
    const ds = await all<{ id: string; name: string; state: string; rounds_used: number; rounds_agreed: number; owner_id: string | null; due_on: string | null; recurring: number }>(
      'SELECT id, name, state, rounds_used, rounds_agreed, owner_id, due_on, recurring FROM deliverables WHERE cycle_id = ?',
      feb.id,
    )
    expect(ds).toHaveLength(2)
    const posts = ds.find((d) => d.name === 'Monthly posts')!
    expect(posts).toMatchObject({ state: 'not_started', rounds_used: 0, rounds_agreed: 3, owner_id: w.memberA.id, due_on: '2027-02-28', recurring: 1 })
    expect(by('Design the posts')?.deliverable_id).toBe(posts.id)
    // An owner who no longer works here does not come with the copy.
    expect(ds.find((d) => d.name === 'Monthly report deck')).toMatchObject({ state: 'not_started', owner_id: null })
  })

  it('a repeating Milestone is copied, not done, dated the same way', async () => {
    expect(await all('SELECT name, due_on, done_on, stage_id, recurring FROM milestones WHERE cycle_id = ?', feb.id)).toEqual([
      { name: 'Posts approved', due_on: '2027-02-25', done_on: null, stage_id: stages[2], recurring: 1 },
    ])
  })

  it('the new Cycle starts at the first live Stage', () => {
    expect(feb.stage_id).toBe(stages[1])
  })

  it('one in-app notice per assignee, no email', async () => {
    const notices = await all<{ user_id: string; title: string; href: string }>("SELECT user_id, title, href FROM notices WHERE kind = 'cycle-ready' ORDER BY user_id")
    expect(notices).toHaveLength(2)
    expect(notices.map((n) => n.user_id).sort()).toEqual([w.manager.id, w.memberA.id].sort())
    for (const n of notices) expect(n).toMatchObject({ title: 'February 2027 tasks are ready: Kaveri Heights identity', href: '/projects/SD-26-001' })
    expect(await get("SELECT count(*)::int AS n FROM outbox WHERE kind = 'cycle-ready'")).toEqual({ n: 0 })
  })
})

describe('makeDueCycles: later months', () => {
  it('March on 24 February, from February; a missed April alone on 10 April', async () => {
    await solo(social)
    expect(await makeDueCycles('2027-02-24')).toEqual({ made: 1 })
    expect(await months(social)).toEqual(['2027-01', '2027-02', '2027-03'])
    const mar = await cycleOf(social, '2027-03')
    expect(await get('SELECT due_on FROM tasks WHERE cycle_id = ? AND title = ?', mar.id, 'Content calendar')).toEqual({ due_on: '2027-03-30' })
    expect(await makeDueCycles('2027-04-10')).toEqual({ made: 1 })
    expect(await months(social)).toEqual(['2027-01', '2027-02', '2027-03', '2027-04'])
  })

  it('two runs at once make one Cycle', async () => {
    const [a, b] = await Promise.all([rt.makeCycle(social, '2027-05', 'job'), rt.makeCycle(social, '2027-05', 'job')])
    expect([a, b].filter((x) => x !== null)).toHaveLength(1)
    const may = await cycleOf(social, '2027-05')
    expect(await get("SELECT count(*)::int AS n FROM tasks WHERE cycle_id = ? AND title = 'Content calendar'", may.id)).toEqual({ n: 1 })
    expect(await rt.makeCycle(social, '2027-05', 'job')).toBeNull()
  })
})

describe('startNextCycle and cyclesOf', () => {
  it('startNextCycle makes next month now, once', async () => {
    const dec = (await get<{ id: string }>("SELECT id FROM workstreams WHERE project_id = ? AND category = 'performance_marketing'", w.A.id))!.id
    // solo() left it hidden (archived), and an archived Workstream makes no Cycle: show it again.
    await run('UPDATE workstreams SET archived_at = NULL WHERE id = ?', dec)
    expect(await rt.startNextCycle(w.manager, dec, '2027-01-08')).toEqual({ ok: true, data: { id: expect.any(String), month: '2027-02' } })
    expect((await cycleOf(dec, '2027-02')).made_by).toBe(w.manager.id)
    expect(await rt.startNextCycle(w.manager, dec, '2027-01-09')).toEqual({ ok: false, error: 'The February 2027 cycle is already made.' })
  })

  it('startNextCycle is refused while the Retainer is paused and writes nothing; once resumed it makes the Cycle', async () => {
    // The Brand Experience Retainer was paused in "a paused Retainer … make nothing" and still is.
    const paused = (await get<{ id: string }>("SELECT id FROM workstreams WHERE project_id = ? AND category = 'brand_experience'", w.A.id))!.id
    expect(await get('SELECT retainer_status FROM workstreams WHERE id = ?', paused)).toEqual({ retainer_status: 'paused' })
    await run('UPDATE workstreams SET archived_at = NULL WHERE id = ?', paused) // solo() left it hidden
    const before = await get('SELECT count(*)::int AS n FROM activity WHERE project_id = ?', w.A.id)
    expect(await rt.startNextCycle(w.manager, paused, '2027-01-08')).toEqual({ ok: false, error: 'Resume the retainer first.' })
    expect(await months(paused)).toEqual(['2027-01'])
    expect(await get('SELECT count(*)::int AS n FROM activity WHERE project_id = ?', w.A.id)).toEqual(before)
    // Not allowed and hidden come before it, as for every other answer.
    expect(await rt.startNextCycle(w.memberA, paused, '2027-01-08')).toEqual(DENIED)
    expect(await rt.startNextCycle(w.memberB, paused, '2027-01-08')).toEqual(MISSING)
    expect(await rt.resumeRetainer(w.manager, paused)).toEqual(OK)
    expect(await rt.startNextCycle(w.manager, paused, '2027-01-08')).toEqual({ ok: true, data: { id: expect.any(String), month: '2027-02' } })
    expect(await months(paused)).toEqual(['2027-01', '2027-02'])
  })

  it('startNextCycle makes a Cycle only where the job would: not on an archived Workstream or Project, nor on a Project that is not Active', async () => {
    // The Social Media Retainer on Project B: its only Cycle is January (the job skipped it while B was Paused).
    const id = (await get<{ id: string }>("SELECT id FROM workstreams WHERE project_id = ? AND category = 'social_media'", w.B.id))!.id
    await run('UPDATE workstreams SET archived_at = NULL WHERE id = ?', id) // solo() left it hidden
    expect(await get('SELECT retainer_status FROM workstreams WHERE id = ?', id)).toEqual({ retainer_status: 'running' })
    expect(await months(id)).toEqual(['2027-01'])
    const counts = () =>
      get(`SELECT (SELECT count(*)::int FROM activity) AS activity, (SELECT count(*)::int FROM cycles) AS cycles,
                  (SELECT count(*)::int FROM tasks) AS tasks, (SELECT count(*)::int FROM notices) AS notices`)
    const before = await counts()
    const refused = async (error: string) => {
      for (const actor of [w.manager, w.admin]) expect(await rt.startNextCycle(actor, id, '2027-01-08')).toEqual({ ok: false, error })
      expect(await months(id)).toEqual(['2027-01'])
      expect(await counts()).toEqual(before)
    }

    try {
      for (const status of ['paused', 'completed', 'cancelled']) {
        await run('UPDATE projects SET status = ? WHERE id = ?', status, w.B.id)
        await refused('Set the project to Active first.')
      }
      await run("UPDATE projects SET status = 'active', archived_at = ? WHERE id = ?", AT, w.B.id)
      await refused('Restore the project first.')
      // Archived and Paused at once: restoring comes first.
      await run("UPDATE projects SET status = 'paused' WHERE id = ?", w.B.id)
      await refused('Restore the project first.')
    } finally {
      // Project B as it was, whatever happened above: later tests make Cycles on it.
      await run("UPDATE projects SET status = 'active', archived_at = NULL WHERE id = ?", w.B.id)
    }
    await run('UPDATE workstreams SET archived_at = ? WHERE id = ?', AT, id)
    await refused('Restore the workstream first.')
    // Not allowed and hidden still come before any of them.
    expect(await rt.startNextCycle(w.memberB, id, '2027-01-08')).toEqual(DENIED)
    expect(await rt.startNextCycle(w.memberA, id, '2027-01-08')).toEqual(MISSING)
    // Put right, it makes the Cycle, as the job would on its day.
    await run('UPDATE workstreams SET archived_at = NULL WHERE id = ?', id)
    expect(await rt.startNextCycle(w.manager, id, '2027-01-08')).toEqual({ ok: true, data: { id: expect.any(String), month: '2027-02' } })
    expect(await months(id)).toEqual(['2027-01', '2027-02'])
  })

  it('cyclesOf: newest first, the current one marked, counts that skip unassigned subtasks', async () => {
    await run("UPDATE tasks SET state = 'done' WHERE cycle_id = (SELECT id FROM cycles WHERE workstream_id = ? AND month = '2027-02') AND title IN ('Reel', 'Reel: edit')", social)
    await run("UPDATE deliverables SET state = 'delivered' WHERE cycle_id = (SELECT id FROM cycles WHERE workstream_id = ? AND month = '2027-02')", social)
    const rows = await rt.cyclesOf(w.memberA, social, '2027-02-10')
    expect(rows.map((r) => r.month)).toEqual(['2027-05', '2027-04', '2027-03', '2027-02', '2027-01'])
    expect(rows.filter((r) => r.current).map((r) => r.month)).toEqual(['2027-02'])
    expect(rows[3]).toMatchObject({ stage_name: 'Create', tasks_total: 8, tasks_done: 1, deliverables_total: 2, deliverables_delivered: 2 })
    expect(rows[3]).toMatchObject({ stage_id: stages[1], starts_on: '2027-02-01', ends_on: '2027-02-28' })
    const plain = await all<{ id: string; stage_id: string | null; starts_on: string; ends_on: string }>(
      'SELECT id, stage_id, starts_on, ends_on FROM cycles WHERE workstream_id = ? ORDER BY month DESC',
      social,
    )
    expect(rows.map(({ id, stage_id, starts_on, ends_on }) => ({ id, stage_id, starts_on, ends_on }))).toEqual(plain)
    expect((await rt.cyclesOf(w.manager, social, '2027-09-01')).filter((r) => r.current).map((r) => r.month)).toEqual(['2027-05'])
    expect(await rt.cyclesOf(w.memberB, social, '2027-02-10')).toEqual([])
    expect(await rt.cyclesOf(w.manager, w.A.workstream, '2027-02-10')).toEqual([])
  })
})

describe('startNextCycle when this month has no Cycle', () => {
  it('makes this month\'s Cycle first, then next month\'s; the job then leaves no month out', async () => {
    // Its only Cycle is November, as for a Retainer just resumed or a Project just back to Active.
    const id = await retainer(w.B.id, 'campaigns', '2026-11-02')
    expect(await months(id)).toEqual(['2026-11'])
    expect(await rt.startNextCycle(w.manager, id, '2026-12-07')).toEqual({ ok: true, data: { id: expect.any(String), month: '2026-12' } })
    expect(await months(id)).toEqual(['2026-11', '2026-12'])
    // A second press the same day: next month, as on any Retainer the job looks after.
    expect(await rt.startNextCycle(w.manager, id, '2026-12-07')).toEqual({ ok: true, data: { id: expect.any(String), month: '2027-01' } })
    expect(await rt.startNextCycle(w.manager, id, '2026-12-07')).toEqual({ ok: false, error: 'The January 2027 cycle is already made.' })
    await solo(id)
    expect(await makeDueCycles('2026-12-08')).toEqual({ made: 0 })
    expect(await months(id)).toEqual(['2026-11', '2026-12', '2027-01'])
    await run('UPDATE workstreams SET archived_at = ? WHERE id = ?', AT, id)
  })

  it('cycleToMake: this month when the latest Cycle is before it, else next month', () => {
    expect(rt.cycleToMake('2026-11', '2026-12-07')).toBe('2026-12')
    expect(rt.cycleToMake('2026-12', '2026-12-07')).toBe('2027-01')
    expect(rt.cycleToMake(null, '2026-12-07')).toBe('2027-01')
  })
})

describe('pause, resume and end at the same moment', () => {
  it('"End retainer" and "Resume" pressed together, twenty rounds: an ended Retainer is never running afterwards', async () => {
    const id = await retainer(w.B.id, 'performance_marketing', '2027-01-04')
    const failed: number[] = []
    for (let i = 0; i < 20; i++) {
      await run("UPDATE workstreams SET retainer_status = 'paused', retainer_ended_on = NULL WHERE id = ?", id)
      const [ended] = await Promise.all([rt.endRetainer(w.manager, id, '2027-01-10'), rt.resumeRetainer(w.admin, id)])
      const now = await get<{ retainer_status: string; retainer_ended_on: string | null }>('SELECT retainer_status, retainer_ended_on FROM workstreams WHERE id = ?', id)
      if (JSON.stringify(ended) !== JSON.stringify(OK) || now?.retainer_status !== 'ended' || now.retainer_ended_on !== '2027-01-10') failed.push(i)
    }
    // Ended for good: a resume afterwards is refused.
    expect(await rt.resumeRetainer(w.admin, id)).toEqual(ENDED)
    await run('UPDATE workstreams SET archived_at = ? WHERE id = ?', AT, id)
    expect(failed, 'the rounds that left the Retainer running or not ended on its day').toEqual([])
  })
})

describe('nextCycleMadeOn', () => {
  it('the first day of the month after the day, less CYCLE_LEAD_DAYS', () => {
    expect(rt.CYCLE_LEAD_DAYS).toBe(5)
    expect(rt.nextCycleMadeOn('2026-12-07')).toBe('2026-12-27')
    expect(rt.nextCycleMadeOn('2026-12-28')).toBe('2026-12-27')
    expect(rt.nextCycleMadeOn('2027-02-10')).toBe('2027-02-24')
    expect(rt.nextCycleMadeOn('2028-02-10')).toBe('2028-02-25')
    expect(rt.nextCycleMadeOn('2027-12-31')).toBe('2027-12-27')
  })

  // Last in the file: solo() hides every other Retainer.
  it('makeDueCycles makes next month\'s Cycle on that day and not the day before', async () => {
    const id = await retainer(w.B.id, 'brand_experience', '2027-03-01')
    await solo(id)
    const day = rt.nextCycleMadeOn('2027-03-10')
    expect(day).toBe('2027-03-27')
    await makeDueCycles('2027-03-26')
    expect(await months(id)).toEqual(['2027-03'])
    await makeDueCycles(day)
    expect(await months(id)).toEqual(['2027-03', '2027-04'])
    await run('UPDATE workstreams SET archived_at = ? WHERE id = ?', AT, id)
  })
})
