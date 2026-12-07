// lib/workstreams.ts on the test world: adding a Workstream from its Template (Fixed-scope, Retainer, empty), Stages
// and the current Stage, Blocked, Milestones, the detail read, and every operation's refusals.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'
import type { World } from './helpers/world'

// lib/workstreams.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_uworkstreams')
const ws = await import('@/lib/workstreams')
const { all, get, newId, run, tx } = await import('@/lib/db')
const { makeWorld, setTemplate } = await import('./helpers/world')

const DENIED = { ok: false, error: 'You cannot do that.' }
const MISSING = { ok: false, error: 'That was not found.' }
const OK = { ok: true, data: null }
const AT = '2026-11-02T04:30:00.000Z'
let w: World

const empty = { stages: [], tasks: [], deliverables: [], milestones: [] }

beforeAll(async () => {
  w = await makeWorld()
  // Every Category these tests use gets its Template here, whatever a fresh database happens to hold.
  await setTemplate('website', {
    category: 'website',
    defaultKind: 'fixed',
    stages: [{ name: 'Discovery' }, { name: 'Wireframes' }, { name: 'Design' }, { name: 'Launch' }],
    tasks: [
      { stage: 'Discovery', title: 'Kick-off call', due: 'stage:2' },
      { stage: 'Wireframes', title: 'Draw the wireframes', due: 'stage:3' },
      { stage: 'Launch', title: 'Go live', due: 'stage:1' },
      { stage: null, title: 'Keep the sitemap', due: null },
    ],
    deliverables: [{ name: 'Wireframe set', madeIn: 'Wireframes' }],
    milestones: [{ name: 'Site live', closes: 'Launch' }],
  })
  await setTemplate('social_media', {
    category: 'social_media',
    defaultKind: 'retainer',
    stages: [{ name: 'Plan' }, { name: 'Create' }, { name: 'Publish' }],
    tasks: [
      { stage: 'Plan', title: 'Content calendar', due: 'day:3' },
      { stage: 'Create', title: 'Post designs', due: 'day:20' },
      { stage: 'Plan', title: 'Next month brief', due: 'before:3' },
      { stage: 'Publish', title: 'Monthly report', due: 'next:5' },
      { stage: null, title: 'Brand audit', firstCycleOnly: true },
    ],
    deliverables: [{ name: 'Monthly posts', madeIn: 'Create' }],
    milestones: [],
  })
  await setTemplate('campaigns', { category: 'campaigns', defaultKind: 'fixed', ...empty })
  await setTemplate('brand_experience', { category: 'brand_experience', defaultKind: 'retainer', ...empty })
  await setTemplate('performance_marketing', {
    category: 'performance_marketing',
    defaultKind: 'retainer',
    stages: [{ name: 'Set up' }, { name: 'Run' }],
    tasks: [],
    deliverables: [],
    milestones: [],
  })
  await setTemplate('branding_strategy', { category: 'branding_strategy', defaultKind: 'fixed', stages: [{ name: 'Research' }], tasks: [], deliverables: [], milestones: [] })
})
afterAll(async () => {
  await temp.done()
})

const stagesOf = (id: string) =>
  all<{ id: string; name: string; sort: number; skipped: number; started_on: string | null; finished_on: string | null }>(
    'SELECT id, name, sort, skipped, started_on, finished_on FROM workstream_stages WHERE workstream_id = ? ORDER BY sort',
    id,
  )
const row = (id: string) =>
  get<{ kind: string; stage_id: string | null; done_on: string | null; retainer_status: string | null; start_on: string | null; due_on: string | null; lead_id: string | null; blocked_at: string | null; blocked_reason: string | null; blocked_by: string | null; archived_at: string | null }>(
    'SELECT * FROM workstreams WHERE id = ?',
    id,
  )
const tasksOf = (id: string) =>
  all<{ id: string; title: string; stage_id: string | null; cycle_id: string | null; due_on: string | null; due_rule: string | null; recurring: number }>(
    'SELECT id, title, stage_id, cycle_id, due_on, due_rule, recurring FROM tasks WHERE workstream_id = ? ORDER BY sort, title',
    id,
  )
/** A Project of Kaveri Estates of its own, starting on `startOn`, for the cases the world's two Projects cannot show. */
async function projectStarting(code: string, startOn: string | null): Promise<string> {
  const e = await put('enquiries', { id: newId(), client_id: w.client, title: `Enquiry for ${code}`, stage: 'won', received_on: '2026-11-01', created_by: w.manager.id, created_at: AT })
  return put('projects', { id: newId(), client_id: w.client, enquiry_id: e, code, name: `Project ${code}`, status: 'active', start_on: startOn, created_by: w.manager.id, created_at: AT })
}

const madeId = (r: { ok: boolean; data?: unknown }) => {
  expect(r.ok).toBe(true)
  return (r as { ok: true; data: { id: string } }).data.id
}

describe('helpers', () => {
  it('monthOf and cycleBounds give the calendar month', () => {
    expect(ws.monthOf('2027-01-18')).toBe('2027-01')
    expect(ws.cycleBounds('2027-02')).toEqual({ startsOn: '2027-02-01', endsOn: '2027-02-28' })
    expect(ws.cycleBounds('2028-02')).toEqual({ startsOn: '2028-02-01', endsOn: '2028-02-29' })
    expect(ws.cycleBounds('2027-12')).toEqual({ startsOn: '2027-12-01', endsOn: '2027-12-31' })
    expect(ws.cycleBounds('2027-04').endsOn).toBe('2027-04-30')
  })
})

let website: string
let social: string

describe('adding a Workstream', () => {
  it('Fixed-scope: copies the Template, the first Stage is current and starts on the day it is added to a running Project', async () => {
    // Project A started on 2 November; the Workstream is added on 7 December and starts that day.
    website = madeId(await ws.addWorkstream(w.manager, w.A.id, { category: 'website' }, '2026-12-07'))
    const r = await row(website)
    expect(r).toMatchObject({ kind: 'fixed', retainer_status: null, start_on: '2026-12-07', done_on: null })
    const stages = await stagesOf(website)
    expect(stages.map((s) => s.name)).toEqual(['Discovery', 'Wireframes', 'Design', 'Launch'])
    expect(r?.stage_id).toBe(stages[0].id)
    expect(stages.map((s) => s.started_on)).toEqual(['2026-12-07', null, null, null])
    const tasks = await tasksOf(website)
    const by = (t: string) => tasks.find((k) => k.title === t)
    expect(by('Kick-off call')).toMatchObject({ stage_id: stages[0].id, due_on: '2026-12-08', cycle_id: null, recurring: 0 })
    expect(by('Draw the wireframes')).toMatchObject({ stage_id: stages[1].id, due_on: null, due_rule: 'stage:3' })
    expect(by('Keep the sitemap')).toMatchObject({ stage_id: null, due_on: null })
    expect(await get('SELECT stage_id FROM deliverables WHERE workstream_id = ?', website)).toEqual({ stage_id: stages[1].id })
    expect(await get('SELECT stage_id, due_on FROM milestones WHERE workstream_id = ?', website)).toEqual({ stage_id: stages[3].id, due_on: null })
    expect(await all('SELECT 1 FROM cycles WHERE workstream_id = ?', website)).toEqual([])
  })

  it('added to a Project that has not started yet, it starts with the Project', async () => {
    const later = await projectStarting('SD-26-090', '2027-01-05')
    const id = madeId(await ws.addWorkstream(w.manager, later, { category: 'website' }, '2026-12-07'))
    expect(await row(id)).toMatchObject({ start_on: '2027-01-05' })
    expect((await stagesOf(id))[0].started_on).toBe('2027-01-05')
    expect((await tasksOf(id)).find((t) => t.title === 'Kick-off call')?.due_on).toBe('2027-01-06')
    // A Project with no start date: the day it is added.
    const undated = await projectStarting('SD-26-091', null)
    const other = madeId(await ws.addWorkstream(w.manager, undated, { category: 'website' }, '2026-12-07'))
    expect(await row(other)).toMatchObject({ start_on: '2026-12-07' })
  })

  it('a second Workstream of the same Category is refused, archived or not', async () => {
    expect(await ws.addWorkstream(w.manager, w.A.id, { category: 'website' })).toEqual({ ok: false, error: 'This project already has a Website workstream.' })
    expect(await ws.addWorkstream(w.manager, w.A.id, { category: 'branding' })).toEqual({ ok: false, error: 'This project already has a Branding workstream.' })
    expect((await stagesOf(website)).length).toBe(4)
  })

  it('a Retainer: running, one Cycle for the start month at the first Stage, and nothing due before the start', async () => {
    social = madeId(await ws.addWorkstream(w.manager, w.A.id, { category: 'social_media', startOn: '2027-01-18' }, '2026-12-07'))
    const r = await row(social)
    expect(r).toMatchObject({ kind: 'retainer', retainer_status: 'running', stage_id: null, start_on: '2027-01-18' })
    const stages = await stagesOf(social)
    expect(stages.map((s) => s.name)).toEqual(['Plan', 'Create', 'Publish'])
    expect(stages.every((s) => s.started_on === null)).toBe(true)
    const cycles = await all<{ id: string; month: string; starts_on: string; ends_on: string; stage_id: string; made_by: string }>(
      'SELECT id, month, starts_on, ends_on, stage_id, made_by FROM cycles WHERE workstream_id = ?',
      social,
    )
    expect(cycles).toHaveLength(1)
    const [c] = cycles
    expect(c).toMatchObject({ month: '2027-01', starts_on: '2027-01-01', ends_on: '2027-01-31', stage_id: stages[0].id, made_by: w.manager.id })
    const tasks = await tasksOf(social)
    expect(tasks).toHaveLength(5)
    expect(tasks.every((t) => t.cycle_id === c.id)).toBe(true)
    const by = (t: string) => tasks.find((k) => k.title === t)
    for (const t of ['Content calendar', 'Post designs', 'Next month brief', 'Monthly report']) expect(by(t)?.recurring).toBe(1)
    expect(by('Brand audit')).toMatchObject({ recurring: 0, due_on: null })
    expect(tasks.filter((t) => t.due_on !== null && t.due_on < '2027-01-18')).toEqual([])
    expect(by('Content calendar')?.due_on).toBe('2027-01-18')
    expect(by('Post designs')?.due_on).toBe('2027-01-20')
    expect(by('Monthly report')?.due_on).toBe('2027-02-05')
    expect(await get('SELECT cycle_id, recurring FROM deliverables WHERE workstream_id = ?', social)).toEqual({ cycle_id: c.id, recurring: 1 })
  })

  it('a Retainer has no end date', async () => {
    expect(await ws.addWorkstream(w.manager, w.B.id, { category: 'social_media', dueOn: '2027-06-30' })).toEqual({ ok: false, error: 'A retainer has no end date.' })
    expect(await get("SELECT 1 FROM workstreams WHERE project_id = ? AND category = 'social_media'", w.B.id)).toBeUndefined()
  })

  it('an empty Template gives one Stage named Onboarding, Fixed-scope or Retainer', async () => {
    const fixed = madeId(await ws.addWorkstream(w.manager, w.A.id, { category: 'campaigns', startOn: '2026-12-09' }))
    const fs = await stagesOf(fixed)
    expect(fs.map((s) => [s.name, s.started_on])).toEqual([['Onboarding', '2026-12-09']])
    expect((await row(fixed))?.stage_id).toBe(fs[0].id)
    const ret = madeId(await ws.addWorkstream(w.manager, w.A.id, { category: 'brand_experience', startOn: '2026-12-09' }))
    const rs = await stagesOf(ret)
    expect(rs.map((s) => s.name)).toEqual(['Onboarding'])
    expect(await all('SELECT month, stage_id FROM cycles WHERE workstream_id = ?', ret)).toEqual([{ month: '2026-12', stage_id: rs[0].id }])
  })

  it('kind, lead and dates are checked; the kind given beats the Template', async () => {
    expect(await ws.addWorkstream(w.manager, w.B.id, { category: 'branding_strategy', startOn: '2026-02-30' })).toEqual({ ok: false, error: 'Write the date as day, month and year.' })
    expect(await ws.addWorkstream(w.manager, w.B.id, { category: 'branding_strategy', leadId: w.clientLevel.id })).toEqual({
      ok: false, error: 'Choose an active Admin, Manager or Member as the lead.',
    })
    expect((await ws.addWorkstream(w.manager, w.B.id, { category: 'nope' as never })).ok).toBe(false)
    const id = madeId(await ws.addWorkstream(w.admin, w.B.id, { category: 'branding_strategy', kind: 'retainer', startOn: '2027-03-04' }))
    expect(await row(id)).toMatchObject({ kind: 'retainer', retainer_status: 'running' })
    expect(await all('SELECT month FROM cycles WHERE workstream_id = ?', id)).toEqual([{ month: '2027-03' }])
  })

  it('inside the caller\'s transaction it rolls back with it', async () => {
    await expect(
      tx(async () => {
        const made = await ws.addWorkstream(w.admin, w.B.id, { category: 'campaigns' })
        expect(made.ok).toBe(true)
        throw new Error('the caller failed')
      }),
    ).rejects.toThrow('the caller failed')
    expect(await get("SELECT 1 FROM workstreams WHERE project_id = ? AND category = 'campaigns'", w.B.id)).toBeUndefined()
  })
})

describe('moving through the Stages (Fixed-scope)', () => {
  it('advanceStage dates the next Stage\'s undated stage:N tasks from the day and leaves dated ones alone', async () => {
    const stages = await stagesOf(website)
    const dated = await put('tasks', {
      id: newId(), project_id: w.A.id, workstream_id: website, stage_id: stages[1].id, title: 'Already dated', due_on: '2027-01-30', due_rule: 'stage:5', created_at: AT,
    })
    const finished = await put('tasks', {
      id: newId(), project_id: w.A.id, workstream_id: website, stage_id: stages[1].id, title: 'Done already', state: 'done', due_rule: 'stage:2', created_at: AT,
    })
    const archived = await put('tasks', {
      id: newId(), project_id: w.A.id, workstream_id: website, stage_id: stages[1].id, title: 'Archived', due_rule: 'stage:2', created_at: AT, archived_at: AT,
    })
    expect(await ws.advanceStage(w.manager, website, '2026-12-14')).toEqual(OK)
    expect((await row(website))?.stage_id).toBe(stages[1].id)
    const tasks = await tasksOf(website)
    expect(tasks.find((t) => t.title === 'Draw the wireframes')?.due_on).toBe('2026-12-16')
    expect(tasks.find((t) => t.id === dated)?.due_on).toBe('2027-01-30')
    expect(tasks.find((t) => t.id === finished)?.due_on).toBeNull()
    expect(tasks.find((t) => t.id === archived)?.due_on).toBeNull()
    expect(tasks.find((t) => t.title === 'Go live')?.due_on).toBeNull()
    const after = await stagesOf(website)
    expect(after[0]).toMatchObject({ started_on: '2026-12-07', finished_on: '2026-12-14' })
    expect(after[1]).toMatchObject({ started_on: '2026-12-14', finished_on: null })
  })

  it('setStage writes one stage activity row with the two Stage names', async () => {
    const stages = await stagesOf(website)
    expect(await ws.setStage(w.manager, website, stages[0].id, '2026-12-15')).toEqual(OK)
    const rows = await all<{ kind: string; old_value: string; new_value: string; subject_type: string; project_id: string; user_id: string }>(
      "SELECT kind, old_value, new_value, subject_type, project_id, user_id FROM activity WHERE subject_id = ? AND kind = 'stage' ORDER BY at, id",
      website,
    )
    expect(rows).toHaveLength(2)
    expect(rows).toContainEqual({ kind: 'stage', old_value: 'Wireframes', new_value: 'Discovery', subject_type: 'workstream', project_id: w.A.id, user_id: w.manager.id })
    // Going back: the Stage entered keeps its first start and is no longer finished.
    expect((await stagesOf(website))[0]).toMatchObject({ started_on: '2026-12-07', finished_on: null })
    expect(await ws.setStage(w.manager, website, stages[0].id, '2026-12-15')).toEqual(OK)
    expect((await all("SELECT 1 FROM activity WHERE subject_id = ? AND kind = 'stage'", website)).length).toBe(2)
  })

  it('setStage refuses a Stage of another Workstream, a skipped Stage and a Retainer', async () => {
    const stages = await stagesOf(website)
    expect(await ws.setStage(w.manager, website, w.A.stages[1])).toEqual(MISSING)
    expect(await ws.skipStage(w.manager, stages[2].id, true)).toEqual(OK)
    expect(await ws.setStage(w.manager, website, stages[2].id)).toEqual({ ok: false, error: 'That stage is skipped.' })
    const plan = (await stagesOf(social))[1]
    expect((await ws.setStage(w.manager, social, plan.id)).ok).toBe(false)
  })

  it('advancing passes over skipped Stages, and from the last one finishes the Workstream', async () => {
    const stages = await stagesOf(website)
    expect(await ws.advanceStage(w.manager, website, '2026-12-16')).toEqual(OK) // Discovery → Wireframes
    expect(await ws.advanceStage(w.manager, website, '2026-12-17')).toEqual(OK) // Design is skipped → Launch
    expect((await row(website))?.stage_id).toBe(stages[3].id)
    expect((await tasksOf(website)).find((t) => t.title === 'Go live')?.due_on).toBe('2026-12-17')
    expect(await ws.advanceStage(w.manager, website, '2026-12-18')).toEqual(OK)
    expect(await row(website)).toMatchObject({ done_on: '2026-12-18', stage_id: stages[3].id })
    expect((await stagesOf(website))[3].finished_on).toBe('2026-12-18')
    expect((await ws.workstreamDetail(w.manager, website))?.progress).toBe(100)
    expect(await ws.advanceStage(w.manager, website)).toEqual({ ok: false, error: 'Reopen the workstream first.' })
    expect(await ws.setStage(w.manager, website, stages[0].id)).toEqual({ ok: false, error: 'Reopen the workstream first.' })
    expect(await get("SELECT old_value, new_value FROM activity WHERE subject_id = ? AND what = 'Finished the workstream'", website)).toEqual({ old_value: 'Open', new_value: 'Finished' })
  })

  it('reopen clears the finish; a Retainer is ended, not finished', async () => {
    expect(await ws.reopenWorkstream(w.manager, website)).toEqual(OK)
    expect((await row(website))?.done_on).toBeNull()
    expect((await stagesOf(website))[3].finished_on).toBeNull()
    expect(await ws.finishWorkstream(w.manager, website, '2026-12-20')).toEqual(OK)
    expect((await row(website))?.done_on).toBe('2026-12-20')
    expect(await ws.reopenWorkstream(w.manager, website)).toEqual(OK)
    expect(await ws.finishWorkstream(w.manager, social)).toEqual({ ok: false, error: 'A retainer is ended, not finished.' })
    expect(await ws.reopenWorkstream(w.manager, social)).toEqual({ ok: false, error: 'A retainer is ended, not finished.' })
  })
})

describe('a Retainer\'s Cycle', () => {
  it('advanceStage moves the current Cycle and stops at its last Stage', async () => {
    const stages = await stagesOf(social)
    const cycle = (await get<{ id: string }>('SELECT id FROM cycles WHERE workstream_id = ?', social))!.id
    expect(await ws.advanceStage(w.manager, social, '2027-01-20')).toEqual(OK)
    expect(await get('SELECT stage_id FROM cycles WHERE id = ?', cycle)).toEqual({ stage_id: stages[1].id })
    expect((await row(social))?.stage_id).toBeNull()
    expect(await get("SELECT subject_type, old_value, new_value FROM activity WHERE subject_id = ? AND kind = 'stage'", cycle)).toEqual({
      subject_type: 'cycle', old_value: 'Plan', new_value: 'Create',
    })
    expect(await ws.advanceStage(w.manager, social, '2027-01-25')).toEqual(OK)
    expect(await ws.advanceStage(w.manager, social, '2027-01-26')).toEqual({ ok: false, error: 'This cycle is at its last stage.' })
    expect(await ws.setCycleStage(w.manager, cycle, stages[0].id)).toEqual(OK)
    expect(await ws.setCycleStage(w.manager, cycle, w.A.stages[0])).toEqual(MISSING)
  })

  it('the current Stage is the Cycle\'s for the month of the day, else the latest Cycle\'s', async () => {
    const stages = await stagesOf(social)
    const feb = await put('cycles', {
      id: newId(), workstream_id: social, month: '2027-02', starts_on: '2027-02-01', ends_on: '2027-02-28', stage_id: stages[2].id, made_by: 'job', created_at: AT,
    })
    const jan = await ws.workstreamDetail(w.manager, social, '2027-01-28')
    expect(jan?.currentStageId).toBe(stages[0].id)
    expect(jan?.cycles.map((c) => c.month)).toEqual(['2027-01', '2027-02'])
    expect(jan?.progress).toBeNull()
    expect((await ws.workstreamDetail(w.manager, social, '2027-02-03'))?.currentStageId).toBe(stages[2].id)
    expect((await ws.workstreamDetail(w.manager, social, '2027-05-03'))?.currentStageId).toBe(stages[2].id)
    expect((await ws.workstreamDetail(w.manager, social, '2026-12-07'))?.currentStageId).toBe(stages[2].id)
    // advanceStage in January moves January's Cycle, not February's.
    expect(await ws.advanceStage(w.manager, social, '2027-01-28')).toEqual(OK)
    expect(await get('SELECT stage_id FROM cycles WHERE id = ?', feb)).toEqual({ stage_id: stages[2].id })
  })
})

describe('editing Stages', () => {
  it('adds at a place, renames and reorders', async () => {
    const before = await stagesOf(website)
    const id = madeId(await ws.addStage(w.manager, website, '  Content  ', 2))
    expect((await stagesOf(website)).map((s) => s.name)).toEqual(['Discovery', 'Wireframes', 'Content', 'Design', 'Launch'])
    const end = madeId(await ws.addStage(w.manager, website, 'Care'))
    expect((await stagesOf(website)).at(-1)?.id).toBe(end)
    expect(await ws.addStage(w.manager, website, '   ')).toEqual({ ok: false, error: 'Give it a name of 1 to 120 characters.' })
    expect(await ws.renameStage(w.manager, id, 'Copy')).toEqual(OK)
    expect(await ws.moveStageOrder(w.manager, id, 0)).toEqual(OK)
    expect((await stagesOf(website)).map((s) => s.name)).toEqual(['Copy', 'Discovery', 'Wireframes', 'Design', 'Launch', 'Care'])
    expect(await ws.moveStageOrder(w.manager, id, 99)).toEqual(OK)
    expect((await stagesOf(website)).map((s) => s.sort)).toEqual([0, 1, 2, 3, 4, 5])
    expect((await stagesOf(website)).at(-1)?.name).toBe('Copy')
    expect(await ws.renameStage(w.manager, 'nope', 'X')).toEqual(MISSING)
    expect(before.length).toBe(4)
  })

  it('the current Stage, of the Workstream or of any Cycle, cannot be skipped; the last live Stage neither', async () => {
    expect(await ws.skipStage(w.manager, w.A.stages[0], true)).toEqual({ ok: false, error: 'Move the workstream to another stage first.' })
    const cycleStage = (await get<{ stage_id: string }>("SELECT stage_id FROM cycles WHERE workstream_id = ? AND month = '2027-02'", social))!.stage_id
    expect(await ws.skipStage(w.manager, cycleStage, true)).toEqual({ ok: false, error: 'Move the workstream to another stage first.' })
    const onboarding = (await get<{ id: string }>(
      "SELECT s.id FROM workstream_stages s JOIN workstreams x ON x.id = s.workstream_id WHERE x.project_id = ? AND x.category = 'campaigns'",
      w.A.id,
    ))!.id
    expect(await ws.skipStage(w.manager, onboarding, true)).toEqual({ ok: false, error: 'A workstream needs at least one stage.' })
    // A Workstream with no current Stage: the last live one is still kept.
    await run('UPDATE workstreams SET stage_id = NULL WHERE id = ?', w.A.workstream)
    expect(await ws.skipStage(w.manager, w.A.stages[1], true)).toEqual(OK)
    expect(await ws.skipStage(w.manager, w.A.stages[2], true)).toEqual(OK)
    expect(await ws.skipStage(w.manager, w.A.stages[0], true)).toEqual({ ok: false, error: 'A workstream needs at least one stage.' })
    expect(await ws.skipStage(w.manager, w.A.stages[1], false)).toEqual(OK)
    expect(await ws.skipStage(w.manager, w.A.stages[2], false)).toEqual(OK)
    await run('UPDATE workstreams SET stage_id = ? WHERE id = ?', w.A.stages[0], w.A.workstream)
  })

  it('skipping another Stage changes the progress', async () => {
    expect(await ws.setStage(w.manager, w.A.workstream, w.A.stages[1], '2026-12-10')).toEqual(OK)
    expect((await ws.workstreamDetail(w.manager, w.A.workstream))?.progress).toBe(33)
    expect(await ws.skipStage(w.manager, w.A.stages[2], true)).toEqual(OK)
    expect((await ws.workstreamDetail(w.manager, w.A.workstream))?.progress).toBe(50)
    expect(await ws.skipStage(w.manager, w.A.stages[0], true)).toEqual(OK)
    expect((await ws.workstreamDetail(w.manager, w.A.workstream))?.progress).toBe(0)
    expect(await ws.skipStage(w.manager, w.A.stages[0], false)).toEqual(OK)
    expect(await ws.skipStage(w.manager, w.A.stages[2], false)).toEqual(OK)
    expect((await ws.workstreamDetail(w.manager, w.A.workstream))?.progress).toBe(33)
  })
})

describe('Blocked', () => {
  it('needs a reason of 3 to 500 characters', async () => {
    expect(await ws.blockWorkstream(w.admin, w.A.workstream, 'no')).toEqual({ ok: false, error: 'Say what it is waiting for.' })
    expect(await ws.blockWorkstream(w.admin, w.A.workstream, 'x'.repeat(501))).toEqual({ ok: false, error: 'Say what it is waiting for.' })
    expect((await row(w.A.workstream))?.blocked_at).toBeNull()
  })

  it('sets all three columns, records clear → blocked and writes one notice for the Project\'s owner', async () => {
    expect(await ws.blockWorkstream(w.admin, w.A.workstream, '  Waiting for the logo files  ')).toEqual(OK)
    const r = await row(w.A.workstream)
    expect(r?.blocked_at).toBeTruthy()
    expect(r).toMatchObject({ blocked_reason: 'Waiting for the logo files', blocked_by: w.admin.id })
    expect(await all("SELECT user_id FROM notices WHERE kind = 'workstream-blocked'")).toEqual([{ user_id: w.manager.id }])
    expect(await get("SELECT old_value, new_value FROM activity WHERE subject_id = ? AND what = 'Blocked the workstream'", w.A.workstream)).toEqual({
      old_value: 'clear', new_value: 'blocked',
    })
    // A new reason keeps the first time and sends no second notice.
    expect(await ws.blockWorkstream(w.admin, w.A.workstream, 'Waiting for the client copy')).toEqual(OK)
    expect((await row(w.A.workstream))?.blocked_at).toBe(r?.blocked_at)
    expect((await all("SELECT 1 FROM notices WHERE kind = 'workstream-blocked'")).length).toBe(1)
  })

  it('unblock clears all three', async () => {
    expect(await ws.unblockWorkstream(w.manager, w.A.workstream)).toEqual(OK)
    expect(await row(w.A.workstream)).toMatchObject({ blocked_at: null, blocked_reason: null, blocked_by: null })
    expect(await get("SELECT old_value, new_value FROM activity WHERE subject_id = ? AND what = 'Unblocked the workstream'", w.A.workstream)).toEqual({
      old_value: 'blocked', new_value: 'clear',
    })
    expect(await ws.unblockWorkstream(w.manager, w.A.workstream)).toEqual(OK)
  })
})

describe('Milestones', () => {
  it('add, change the date (recorded), mark done, archive', async () => {
    const id = madeId(await ws.addMilestone(w.manager, w.A.workstream, { name: 'Logo approved', dueOn: '2026-12-20' }))
    expect(await ws.addMilestone(w.manager, w.A.workstream, { name: '', dueOn: null })).toEqual({ ok: false, error: 'Give it a name of 1 to 120 characters.' })
    expect(await ws.addMilestone(w.manager, w.A.workstream, { name: 'Bad', dueOn: '2026-13-01' })).toEqual({ ok: false, error: 'Write the date as day, month and year.' })
    expect(await ws.addMilestone(w.manager, w.A.workstream, { name: 'Other', stageId: w.B.stages[0] })).toEqual(MISSING)
    expect((await ws.workstreamDetail(w.manager, w.A.workstream, '2026-12-21'))?.delayed).toBe(true)
    expect(await ws.updateMilestone(w.manager, id, { dueOn: '2026-12-28' })).toEqual(OK)
    expect(await get("SELECT old_value, new_value FROM activity WHERE subject_id = ? AND kind = 'dates' AND what = 'Changed a milestone date'", id)).toEqual({
      old_value: '2026-12-20', new_value: '2026-12-28',
    })
    expect(await ws.updateMilestone(w.manager, id, { name: 'Logo signed off' })).toEqual(OK)
    expect((await all("SELECT 1 FROM activity WHERE subject_id = ? AND what = 'Changed a milestone date'", id)).length).toBe(1)
    expect(await ws.setMilestoneDone(w.manager, id, true, '2026-12-27')).toEqual(OK)
    expect(await get('SELECT name, due_on, done_on FROM milestones WHERE id = ?', id)).toEqual({ name: 'Logo signed off', due_on: '2026-12-28', done_on: '2026-12-27' })
    expect((await ws.workstreamDetail(w.manager, w.A.workstream, '2027-01-05'))?.delayed).toBe(false)
    expect(await ws.setMilestoneDone(w.manager, id, false)).toEqual(OK)
    expect((await ws.workstreamDetail(w.manager, w.A.workstream, '2027-01-05'))?.delayed).toBe(true)
    expect(await ws.archiveMilestone(w.manager, id)).toEqual(OK)
    const detail = await ws.workstreamDetail(w.manager, w.A.workstream, '2027-01-05')
    expect(detail?.milestones.map((m) => m.id)).toEqual([w.A.milestone])
    expect(detail?.delayed).toBe(false)
    expect(await ws.updateMilestone(w.manager, id, { name: 'Again' })).toEqual(MISSING)
  })

  it('into a Cycle: a Cycle of this Workstream only; without one a Retainer\'s goes to the month of the day; recurring', async () => {
    const jan = (await get<{ id: string }>("SELECT id FROM cycles WHERE workstream_id = ? AND month = '2027-01'", social))!.id
    const feb = (await get<{ id: string }>("SELECT id FROM cycles WHERE workstream_id = ? AND month = '2027-02'", social))!.id
    const a = madeId(await ws.addMilestone(w.manager, social, { name: 'Report sent', cycleId: feb, recurring: true }))
    expect(await get('SELECT cycle_id, recurring FROM milestones WHERE id = ?', a)).toEqual({ cycle_id: feb, recurring: 1 })
    const b = madeId(await ws.addMilestone(w.manager, social, { name: 'Shoot day' }, '2027-01-20'))
    expect(await get('SELECT cycle_id, recurring FROM milestones WHERE id = ?', b)).toEqual({ cycle_id: jan, recurring: 0 })
    const c = madeId(await ws.addMilestone(w.manager, social, { name: 'No cycle that month' }, '2027-06-02'))
    expect(await get('SELECT cycle_id FROM milestones WHERE id = ?', c)).toEqual({ cycle_id: null })
    // A Fixed-scope Workstream has no Cycles; another Workstream's Cycle is not found.
    const d = madeId(await ws.addMilestone(w.manager, w.A.workstream, { name: 'Fixed', recurring: false }))
    expect(await get('SELECT cycle_id FROM milestones WHERE id = ?', d)).toEqual({ cycle_id: null })
    expect(await ws.addMilestone(w.manager, w.A.workstream, { name: 'Elsewhere', cycleId: jan })).toEqual(MISSING)
    expect(await ws.addMilestone(w.manager, social, { name: 'Nowhere', cycleId: 'nope' })).toEqual(MISSING)
    expect(await ws.updateMilestone(w.manager, a, { recurring: false })).toEqual(OK)
    expect(await get('SELECT recurring, cycle_id FROM milestones WHERE id = ?', a)).toEqual({ recurring: 0, cycle_id: feb })
    expect(await ws.updateMilestone(w.manager, a, { name: 'Report out' })).toEqual(OK)
    expect(await get('SELECT recurring FROM milestones WHERE id = ?', a)).toEqual({ recurring: 0 })
    // cycleId is for adding only.
    expect((await ws.updateMilestone(w.manager, a, { cycleId: jan } as never)).ok).toBe(false)
    for (const m of [a, b, c, d]) expect(await ws.archiveMilestone(w.manager, m)).toEqual(OK)
  })
})

describe('the Workstream itself', () => {
  it('dates and the lead change with records; a Retainer takes no due date', async () => {
    expect(await ws.updateWorkstream(w.manager, w.A.workstream, { dueOn: '2027-02-15', leadId: w.memberA.id })).toEqual(OK)
    expect(await row(w.A.workstream)).toMatchObject({ due_on: '2027-02-15', lead_id: w.memberA.id, start_on: '2026-11-02' })
    const recs = await all<{ kind: string; old_value: string | null; new_value: string | null }>(
      "SELECT kind, old_value, new_value FROM activity WHERE subject_id = ? AND kind IN ('dates', 'assignment') ORDER BY kind",
      w.A.workstream,
    )
    expect(recs).toEqual([
      { kind: 'assignment', old_value: 'Meera Manager', new_value: 'Arjun Member' },
      { kind: 'dates', old_value: null, new_value: '2027-02-15' },
    ])
    expect(await ws.updateWorkstream(w.manager, w.A.workstream, { dueOn: 'soon' })).toEqual({ ok: false, error: 'Write the date as day, month and year.' })
    expect(await ws.updateWorkstream(w.manager, social, { dueOn: '2027-06-30' })).toEqual({ ok: false, error: 'A retainer has no end date.' })
    expect(await ws.updateWorkstream(w.manager, w.A.workstream, { leadId: w.inactive.id })).toEqual({ ok: false, error: 'Choose an active Admin, Manager or Member as the lead.' })
  })

  it('archive and restore', async () => {
    expect(await ws.archiveWorkstream(w.manager, website)).toEqual(OK)
    expect((await row(website))?.archived_at).toBeTruthy()
    expect(await ws.addWorkstream(w.manager, w.A.id, { category: 'website' })).toEqual({
      ok: false, error: 'This project has an archived Website workstream. Restore it instead.',
    })
    expect((await stagesOf(website)).length).toBe(6)
    expect(await ws.restoreWorkstream(w.manager, website)).toEqual(OK)
    expect(await ws.addWorkstream(w.manager, w.A.id, { category: 'website' })).toEqual({ ok: false, error: 'This project already has a Website workstream.' })
    expect((await row(website))?.archived_at).toBeNull()
  })

  it('the detail read', async () => {
    const d = await ws.workstreamDetail(w.memberA, w.A.workstream, '2026-12-07')
    expect(d?.workstream.id).toBe(w.A.workstream)
    expect(d?.stages.map((s) => s.id)).toEqual(w.A.stages)
    expect(d?.currentStageId).toBe(w.A.stages[1])
    expect(d?.cycles).toEqual([])
    expect(d?.progress).toBe(33)
    expect(d?.late).toBeNull()
    expect(d?.blocked_by_name).toBeNull()
    expect(await ws.workstreamDetail(w.memberA, w.B.workstream)).toBeNull()
    expect(await ws.workstreamDetail(w.outsider, w.A.workstream)).toBeNull()
    expect(await ws.workstreamDetail(w.manager, 'nope')).toBeNull()
  })
})

describe('why a line reads late, and who Blocked it', () => {
  it('late: the earliest passed day among its Milestones, its own date and its Deliverables', async () => {
    // Written straight in: every Category's addWorkstream on Project B belongs to another test.
    const id = await put('workstreams', { id: newId(), project_id: w.B.id, category: 'branding', kind: 'fixed', start_on: '2026-11-02', due_on: '2026-12-10', created_at: AT })
    expect((await ws.workstreamDetail(w.admin, id, '2026-12-10'))?.late).toBeNull()
    expect((await ws.workstreamDetail(w.admin, id, '2026-12-12'))?.late).toEqual({ days: 2, was_due_on: '2026-12-10', what: 'workstream', name: null })
    await put('deliverables', { id: newId(), workstream_id: id, name: 'Strategy deck', due_on: '2026-12-05', created_at: AT })
    await put('deliverables', { id: newId(), workstream_id: id, name: 'Gone', due_on: '2026-11-05', archived_at: AT, created_at: AT })
    const byDeliverable = await ws.workstreamDetail(w.admin, id, '2026-12-12')
    expect(byDeliverable?.late).toEqual({ days: 7, was_due_on: '2026-12-05', what: 'deliverable', name: 'Strategy deck' })
    expect(byDeliverable?.delayed).toBe(true)
    const m = madeId(await ws.addMilestone(w.admin, id, { name: 'Workshop', dueOn: '2026-12-01' }))
    expect((await ws.workstreamDetail(w.admin, id, '2026-12-12'))?.late).toEqual({ days: 11, was_due_on: '2026-12-01', what: 'milestone', name: 'Workshop' })
    expect(await ws.archiveMilestone(w.admin, m)).toEqual(OK)
    expect((await ws.workstreamDetail(w.admin, id, '2026-12-12'))?.late?.what).toBe('deliverable')
  })

  it('a Retainer\'s late looks at every Cycle\'s unarchived Deliverables', async () => {
    const jan = (await get<{ id: string }>("SELECT id FROM cycles WHERE workstream_id = ? AND month = '2027-01'", social))!.id
    const feb = (await get<{ id: string }>("SELECT id FROM cycles WHERE workstream_id = ? AND month = '2027-02'", social))!.id
    const old = await put('deliverables', { id: newId(), workstream_id: social, cycle_id: jan, name: 'January posts', due_on: '2027-01-10', created_at: AT })
    expect((await ws.workstreamDetail(w.manager, social, '2027-02-20'))?.late).toEqual({ days: 41, was_due_on: '2027-01-10', what: 'deliverable', name: 'January posts' })
    await put('deliverables', { id: newId(), workstream_id: social, cycle_id: feb, name: 'February posts', due_on: '2027-02-10', created_at: AT })
    expect((await ws.workstreamDetail(w.manager, social, '2027-02-20'))?.late).toEqual({ days: 41, was_due_on: '2027-01-10', what: 'deliverable', name: 'January posts' })
    expect((await ws.workstreamDetail(w.manager, social, '2027-02-20'))?.delayed).toBe(false)
    await run('UPDATE deliverables SET archived_at = ? WHERE workstream_id = ? AND name IN (?, ?)', AT, social, 'January posts', 'February posts')
    expect(old).toBeTruthy()
  })

  it('blocked_by_name is who Blocked it, null once cleared', async () => {
    expect(await ws.blockWorkstream(w.admin, w.A.workstream, 'Waiting for the copy')).toEqual(OK)
    expect((await ws.workstreamDetail(w.memberA, w.A.workstream))?.blocked_by_name).toBe(w.admin.name)
    expect(await ws.unblockWorkstream(w.manager, w.A.workstream)).toEqual(OK)
    expect((await ws.workstreamDetail(w.memberA, w.A.workstream))?.blocked_by_name).toBeNull()
  })
})

describe('who may', () => {
  it('every operation as a Member: "cannot" on their own Project, "not found" on another', async () => {
    const bRetainer = madeId(await ws.addWorkstream(w.admin, w.B.id, { category: 'performance_marketing', startOn: '2026-12-01' }))
    const bCycle = (await get<{ id: string }>('SELECT id FROM cycles WHERE workstream_id = ?', bRetainer))!.id
    const aCycle = (await get<{ id: string }>("SELECT id FROM cycles WHERE workstream_id = ? AND month = '2027-01'", social))!.id
    const calls = (p: World['A'], cycle: string) => [
      () => ws.addWorkstream(w.memberA, p.id, { category: 'campaigns' }),
      () => ws.addStage(w.memberA, p.workstream, 'Extra'),
      () => ws.renameStage(w.memberA, p.stages[1], 'Renamed'),
      () => ws.moveStageOrder(w.memberA, p.stages[1], 0),
      () => ws.skipStage(w.memberA, p.stages[2], true),
      () => ws.setStage(w.memberA, p.workstream, p.stages[2]),
      () => ws.advanceStage(w.memberA, p.workstream),
      () => ws.setCycleStage(w.memberA, cycle, p.stages[0]),
      () => ws.finishWorkstream(w.memberA, p.workstream),
      () => ws.reopenWorkstream(w.memberA, p.workstream),
      () => ws.blockWorkstream(w.memberA, p.workstream, 'Waiting for photos'),
      () => ws.unblockWorkstream(w.memberA, p.workstream),
      () => ws.addMilestone(w.memberA, p.workstream, { name: 'M', dueOn: '2027-01-01' }),
      () => ws.updateMilestone(w.memberA, p.milestone, { dueOn: '2027-01-01' }),
      () => ws.setMilestoneDone(w.memberA, p.milestone, true),
      () => ws.archiveMilestone(w.memberA, p.milestone),
      () => ws.updateWorkstream(w.memberA, p.workstream, { dueOn: '2027-01-01' }),
      () => ws.archiveWorkstream(w.memberA, p.workstream),
      () => ws.restoreWorkstream(w.memberA, p.workstream),
    ]
    const before = await get<{ n: number }>('SELECT count(*)::int AS n FROM activity')
    for (const call of calls(w.A, aCycle)) expect(await call()).toEqual(DENIED)
    for (const call of calls(w.B, bCycle)) expect(await call()).toEqual(MISSING)
    expect(await get<{ n: number }>('SELECT count(*)::int AS n FROM activity')).toEqual(before)
    expect((await row(w.A.workstream))?.blocked_at).toBeNull()
    // Inactive people and the Client Level see nothing at all.
    expect(await ws.advanceStage(w.inactive, w.A.workstream)).toEqual(MISSING)
    expect(await ws.advanceStage(w.clientLevel, w.A.workstream)).toEqual(MISSING)
  })
})

describe('a lead joins the Project', () => {
  const membersOf = (projectId: string) =>
    all<{ user_id: string }>('SELECT user_id FROM project_members WHERE project_id = ? ORDER BY user_id', projectId)
  const added = (userId: string, projectId: string) =>
    all("SELECT 1 FROM activity WHERE kind = 'assignment' AND what = 'Added a member' AND subject_id = ? AND new_value = (SELECT name FROM users WHERE id = ?)", projectId, userId)
  const notices = (userId: string) => all("SELECT 1 FROM notices WHERE kind = 'project-added' AND user_id = ?", userId)

  it('a new Workstream\'s lead who was not on the Project is on it afterwards, with the record and the notice', async () => {
    expect(await ws.workstreamDetail(w.memberA, w.B.workstream)).toBeNull()
    const id = madeId(await ws.addWorkstream(w.manager, w.B.id, { category: 'campaigns', leadId: w.memberA.id }))
    expect((await membersOf(w.B.id)).map((m) => m.user_id)).toContain(w.memberA.id)
    expect(await added(w.memberA.id, w.B.id)).toHaveLength(1)
    expect(await notices(w.memberA.id)).toHaveLength(1)
    expect((await ws.workstreamDetail(w.memberA, id))?.workstream.lead_id).toBe(w.memberA.id)
    expect(await ws.workstreamDetail(w.memberA, w.B.workstream)).not.toBeNull()
  })

  it('a changed lead who was not on the Project joins it', async () => {
    expect(await ws.workstreamDetail(w.outsider, w.B.workstream)).toBeNull()
    expect(await ws.updateWorkstream(w.manager, w.B.workstream, { leadId: w.outsider.id })).toEqual(OK)
    expect(await ws.workstreamDetail(w.outsider, w.B.workstream)).not.toBeNull()
    expect(await added(w.outsider.id, w.B.id)).toHaveLength(1)
    expect(await notices(w.outsider.id)).toHaveLength(1)
  })

  it('a lead already on the Project gets no second row, record or notice', async () => {
    const before = await membersOf(w.B.id)
    madeId(await ws.addWorkstream(w.manager, w.B.id, { category: 'brand_experience', leadId: w.memberB.id }))
    expect(await ws.updateWorkstream(w.manager, w.B.workstream, { leadId: w.memberB.id })).toEqual(OK)
    expect(await ws.updateWorkstream(w.manager, w.B.workstream, { leadId: w.outsider.id })).toEqual(OK)
    expect(await membersOf(w.B.id)).toEqual(before)
    expect(await added(w.memberB.id, w.B.id)).toHaveLength(0)
    expect(await notices(w.memberB.id)).toHaveLength(0)
    expect(await added(w.outsider.id, w.B.id)).toHaveLength(1)
    expect(await notices(w.outsider.id)).toHaveLength(1)
  })

  it('rolls back with the Workstream when the caller\'s transaction fails', async () => {
    await expect(
      tx(async () => {
        expect((await ws.addWorkstream(w.admin, w.B.id, { category: 'social_media', leadId: w.inactive.id })).ok).toBe(false)
        expect((await ws.addWorkstream(w.admin, w.A.id, { category: 'performance_marketing', leadId: w.memberB.id })).ok).toBe(true)
        throw new Error('the caller failed')
      }),
    ).rejects.toThrow('the caller failed')
    expect((await membersOf(w.A.id)).map((m) => m.user_id)).not.toContain(w.memberB.id)
    expect(await get("SELECT 1 FROM workstreams WHERE project_id = ? AND category = 'performance_marketing'", w.A.id)).toBeUndefined()
  })
})

describe('wrong-shaped arguments', () => {
  it('answers not found, and throws nothing, for an id that is not a string', async () => {
    // What a tampered call to a server action can send where an id belongs (none at all arrives as undefined).
    const shapes: unknown[] = [undefined, null, 5, {}, [], 'x'.repeat(5000)]
    const calls: [string, (bad: string) => Promise<unknown>][] = [
      ['addWorkstream', (bad) => ws.addWorkstream(w.manager, bad, { category: 'campaigns' })],
      ['updateWorkstream', (bad) => ws.updateWorkstream(w.manager, bad, {})],
      ['archiveWorkstream', (bad) => ws.archiveWorkstream(w.manager, bad)],
      ['restoreWorkstream', (bad) => ws.restoreWorkstream(w.manager, bad)],
      ['advanceStage', (bad) => ws.advanceStage(w.manager, bad)],
      ['setCycleStage', (bad) => ws.setCycleStage(w.manager, bad, w.A.stages[1])],
      ['reopenWorkstream', (bad) => ws.reopenWorkstream(w.manager, bad)],
      ['blockWorkstream', (bad) => ws.blockWorkstream(w.manager, bad, 'Waiting for the copy.')],
      ['unblockWorkstream', (bad) => ws.unblockWorkstream(w.manager, bad)],
      ['addStage', (bad) => ws.addStage(w.manager, bad, 'Extra')],
      ['renameStage', (bad) => ws.renameStage(w.manager, bad, 'Renamed')],
      ['moveStageOrder', (bad) => ws.moveStageOrder(w.manager, bad, 0)],
      ['skipStage', (bad) => ws.skipStage(w.manager, bad, true)],
      ['addMilestone', (bad) => ws.addMilestone(w.manager, bad, { name: 'Launch' })],
      ['updateMilestone', (bad) => ws.updateMilestone(w.manager, bad, { name: 'Launch' })],
      ['setMilestoneDone', (bad) => ws.setMilestoneDone(w.manager, bad, true)],
      ['archiveMilestone', (bad) => ws.archiveMilestone(w.manager, bad)],
    ]
    for (const [name, call] of calls) {
      for (const bad of shapes) expect(await call(bad as string), `${name}(${JSON.stringify(bad)?.slice(0, 12)})`).toEqual({ ok: false, error: 'That was not found.' })
    }
  })
})

describe('a move names the Stage it moves to', () => {
  const moves = (subject: string) =>
    all<{ old_value: string | null; new_value: string | null }>("SELECT old_value, new_value FROM activity WHERE subject_id = ? AND kind = 'stage' ORDER BY at, id", subject)

  it('two moves to the same Stage at once: one change, one activity row, the start not stamped again', async () => {
    const project = await projectStarting('SD-26-092', '2026-12-01')
    const id = madeId(await ws.addWorkstream(w.manager, project, { category: 'website' }, '2026-12-01'))
    const stages = await stagesOf(id)
    const both = await Promise.all([ws.setStage(w.manager, id, stages[1].id, '2026-12-07'), ws.setStage(w.admin, id, stages[1].id, '2026-12-08')])
    expect(both).toEqual([OK, OK])
    expect((await row(id))?.stage_id).toBe(stages[1].id)
    expect(await moves(id)).toEqual([{ old_value: 'Discovery', new_value: 'Wireframes' }])
    const after = await stagesOf(id)
    expect([after[0].finished_on, after[1].started_on]).toEqual([expect.stringMatching(/^2026-12-0[78]$/), after[0].finished_on])
    // A later press from a page that still offers Wireframes changes nothing.
    expect(await ws.setStage(w.manager, id, stages[1].id, '2026-12-09')).toEqual(OK)
    expect(await moves(id)).toHaveLength(1)
    expect((await stagesOf(id))[1].started_on).toBe(after[1].started_on)
  })

  it('a move back from Development to Design makes Design current, with one "Moved the Stage" row', async () => {
    const project = await projectStarting('SD-26-093', '2026-12-01')
    const id = madeId(await ws.addWorkstream(w.manager, project, { category: 'website' }, '2026-12-01'))
    madeId(await ws.addStage(w.manager, id, 'Development', 3))
    const stages = await stagesOf(id)
    const [design, development] = [stages[2], stages[3]]
    expect([design.name, development.name]).toEqual(['Design', 'Development'])
    expect(await ws.setStage(w.manager, id, development.id, '2026-12-10')).toEqual(OK)
    expect(await ws.setStage(w.manager, id, design.id, '2026-12-11')).toEqual(OK)
    expect((await row(id))?.stage_id).toBe(design.id)
    expect(await moves(id)).toEqual([
      { old_value: 'Discovery', new_value: 'Development' },
      { old_value: 'Development', new_value: 'Design' },
    ])
    expect(await all("SELECT what FROM activity WHERE subject_id = ? AND kind = 'stage' AND old_value = 'Development'", id)).toEqual([{ what: 'Moved the Stage' }])
    const after = await stagesOf(id)
    expect(after[2]).toMatchObject({ started_on: '2026-12-11', finished_on: null })
    expect(after[3]).toMatchObject({ started_on: '2026-12-10', finished_on: '2026-12-11' })
  })

  it('a Retainer\'s Cycle: two moves to the same Stage at once write one row; a move back writes its own', async () => {
    const project = await projectStarting('SD-26-094', '2026-12-01')
    const id = madeId(await ws.addWorkstream(w.manager, project, { category: 'social_media' }, '2026-12-01'))
    const cycle = (await get<{ id: string }>('SELECT id FROM cycles WHERE workstream_id = ?', id))!.id
    const stages = await stagesOf(id)
    const both = await Promise.all([ws.setCycleStage(w.manager, cycle, stages[2].id, '2026-12-07'), ws.setCycleStage(w.admin, cycle, stages[2].id, '2026-12-07')])
    expect(both).toEqual([OK, OK])
    expect(await ws.setCycleStage(w.manager, cycle, stages[0].id, '2026-12-08')).toEqual(OK)
    expect(await moves(cycle)).toEqual([
      { old_value: 'Plan', new_value: 'Publish' },
      { old_value: 'Publish', new_value: 'Plan' },
    ])
    expect(await get('SELECT stage_id FROM cycles WHERE id = ?', cycle)).toEqual({ stage_id: stages[0].id })
  })
})

describe('a Workstream made with the kind its Template is not written for', () => {
  it('a Retainer from a Fixed-scope Template: its first Cycle dates the first Stage\'s stage:N tasks from the start', async () => {
    const project = await projectStarting('SD-26-095', '2026-12-01')
    // Wednesday 9 December: "Kick-off call" (Discovery, stage:2) is due on the second working day, Thursday the 10th.
    const id = madeId(await ws.addWorkstream(w.manager, project, { category: 'website', kind: 'retainer', startOn: '2026-12-09' }, '2026-12-07'))
    const cycle = (await get<{ id: string; month: string }>('SELECT id, month FROM cycles WHERE workstream_id = ?', id))!
    expect(cycle.month).toBe('2026-12')
    const tasks = await tasksOf(id)
    const by = (t: string) => tasks.find((k) => k.title === t)
    expect(by('Kick-off call')).toMatchObject({ due_on: '2026-12-10', due_rule: 'stage:2', cycle_id: cycle.id, recurring: 1 })
    // A later Stage's task waits for its Stage, as in a Fixed-scope Workstream.
    expect(by('Draw the wireframes')).toMatchObject({ due_on: null, due_rule: 'stage:3' })
    expect(by('Go live')).toMatchObject({ due_on: null })
    expect(by('Keep the sitemap')).toMatchObject({ due_on: null })
  })

  it('a Fixed-scope Workstream from a Retainer Template gets its set-up tasks as ordinary tasks', async () => {
    const project = await projectStarting('SD-26-096', '2026-12-01')
    const id = madeId(await ws.addWorkstream(w.manager, project, { category: 'social_media', kind: 'fixed', startOn: '2026-12-09' }, '2026-12-07'))
    expect(await row(id)).toMatchObject({ kind: 'fixed', retainer_status: null })
    expect(await all('SELECT 1 FROM cycles WHERE workstream_id = ?', id)).toEqual([])
    const tasks = await tasksOf(id)
    const by = (t: string) => tasks.find((k) => k.title === t)
    expect(by('Brand audit')).toMatchObject({ cycle_id: null, recurring: 0, due_on: null })
    // day:, before: and next: name a day of a month a Fixed-scope Workstream does not have: undated.
    for (const t of ['Content calendar', 'Post designs', 'Next month brief', 'Monthly report']) expect(by(t), t).toMatchObject({ due_on: null, cycle_id: null, recurring: 0 })
    expect(tasks).toHaveLength(5)
  })
})
