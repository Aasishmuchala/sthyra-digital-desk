// lib/templates.ts: reads and edits for Admin and Manager only, and the copy into a Workstream.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Category } from '@/lib/domain'
import { useTempDb } from './helpers/tempdb'
import type { World } from './helpers/world'

let temp: { done: () => Promise<void> }
let db: typeof import('@/lib/db')
let t: typeof import('@/lib/templates')
let w: World
let setTemplate: typeof import('./helpers/world').setTemplate

beforeAll(async () => {
  temp = useTempDb('ddesk_utemplates')
  db = await import('@/lib/db')
  t = await import('@/lib/templates')
  const world = await import('./helpers/world')
  setTemplate = world.setTemplate
  w = await world.makeWorld()
}, 120_000)

afterAll(async () => {
  await temp.done()
})

const NO = { ok: false, error: 'You cannot do that.' }

/** A fresh database holds the seven seeded Templates (lib/templates-seed.ts). A test that edits one starts it empty. */
const empty = (category: Category) => setTemplate(category, { category, defaultKind: 'fixed', stages: [], tasks: [], deliverables: [], milestones: [] })

async function makeWorkstream(category: Category, kind: 'fixed' | 'retainer'): Promise<{ id: string; cycle?: string }> {
  const id = db.newId()
  await db.run(
    `INSERT INTO workstreams (id, project_id, category, kind, retainer_status, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    id, w.A.id, category, kind, kind === 'retainer' ? 'running' : null, '2026-12-01T00:00:00.000Z',
  )
  if (kind === 'fixed') return { id }
  const cycle = db.newId()
  await db.run(
    `INSERT INTO cycles (id, workstream_id, month, starts_on, ends_on, made_by, created_at) VALUES (?, ?, '2027-01', '2027-01-01', '2027-01-31', 'job', ?)`,
    cycle, id, '2026-12-01T00:00:00.000Z',
  )
  return { id, cycle }
}

describe('reading', () => {
  it('lists seven Templates for a Manager and nothing for a Member', async () => {
    const list = await t.listTemplates(w.manager)
    expect(list).toHaveLength(7)
    expect(list.map((x) => x.category)).toEqual(['branding', 'website', 'social_media', 'campaigns', 'performance_marketing', 'branding_strategy', 'brand_experience'])
    expect(await t.listTemplates(w.memberA)).toEqual([])
    expect(await t.getTemplate(w.memberA, 'website')).toBeNull()
  })
})

describe('permission', () => {
  it('refuses every operation to a Member', async () => {
    await empty('campaigns')
    const stage = await t.addTemplateStage(w.manager, 'campaigns', { name: 'Plan' })
    if (!stage.ok) throw new Error(stage.error)
    const sid = stage.data.id
    const results = [
      await t.setTemplateKind(w.memberA, 'campaigns', 'retainer'),
      await t.addTemplateStage(w.memberA, 'campaigns', { name: 'X' }),
      await t.updateTemplateStage(w.memberA, sid, { name: 'Y' }),
      await t.moveTemplateStage(w.memberA, sid, 0),
      await t.archiveTemplateStage(w.memberA, sid),
      await t.addTemplateTask(w.memberA, 'campaigns', { title: 'X' }),
      await t.updateTemplateTask(w.memberA, 'nope', { title: 'X' }),
      await t.archiveTemplateTask(w.memberA, 'nope'),
      await t.addTemplateDeliverable(w.memberA, 'campaigns', { name: 'X' }),
      await t.updateTemplateDeliverable(w.memberA, 'nope', { name: 'X' }),
      await t.archiveTemplateDeliverable(w.memberA, 'nope'),
      await t.addTemplateMilestone(w.memberA, 'campaigns', { name: 'X' }),
      await t.updateTemplateMilestone(w.memberA, 'nope', { name: 'X' }),
      await t.archiveTemplateMilestone(w.memberA, 'nope'),
    ]
    for (const r of results) expect(r).toEqual(NO)
    const v = (await t.getTemplate(w.manager, 'campaigns'))!
    expect(v.stages.map((s) => s.name)).toEqual(['Plan'])
  })
})

describe('editing', () => {
  it('adds, edits, reorders and archives', async () => {
    const cat: Category = 'social_media'
    await empty(cat)
    const a = await t.addTemplateStage(w.manager, cat, { name: 'One', whatHappens: 'Talk', finishedWhen: 'Done' })
    const b = await t.addTemplateStage(w.admin, cat, { name: 'Two' })
    if (!a.ok || !b.ok) throw new Error('stage')
    expect((await t.addTemplateStage(w.manager, cat, { name: '  ' })).ok).toBe(false)
    expect((await t.addTemplateStage(w.manager, cat, { name: 'x'.repeat(121) })).ok).toBe(false)

    await t.moveTemplateStage(w.manager, b.data.id, 0)
    expect((await t.getTemplate(w.manager, cat))!.stages.map((s) => s.name)).toEqual(['Two', 'One'])

    const task = await t.addTemplateTask(w.manager, cat, { title: 'Plan', stageId: a.data.id, due: '4', department: 'marketing', estimateHours: 2.5 })
    if (!task.ok) throw new Error(task.error)
    const bad = await t.addTemplateTask(w.manager, cat, { title: 'Bad', due: 'Next 3' })
    expect(bad).toEqual({ ok: false, error: 'Write the day as a number, or "Next 3" for a retainer.' })

    await t.setTemplateKind(w.manager, cat, 'retainer')
    expect((await t.addTemplateTask(w.manager, cat, { title: 'Monthly', due: 'Next 3', firstCycleOnly: false })).ok).toBe(true)
    expect((await t.addTemplateTask(w.manager, cat, { title: 'Setup', due: '', firstCycleOnly: true })).ok).toBe(true)
    expect((await t.updateTemplateTask(w.manager, task.data.id, { due: '-5' })).ok).toBe(true)

    const del = await t.addTemplateDeliverable(w.manager, cat, { name: 'Calendar', stageId: a.data.id, roundsAgreed: 1 })
    const ms = await t.addTemplateMilestone(w.manager, cat, { name: 'Live', stageId: a.data.id, whenNote: 'Closes One' })
    if (!del.ok || !ms.ok) throw new Error('rows')

    let v = (await t.getTemplate(w.manager, cat))!
    expect(v.default_kind).toBe('retainer')
    expect(v.tasks.find((k) => k.title === 'Plan')!.due_rule).toBe('before:5')
    expect(v.tasks.find((k) => k.title === 'Plan')!.estimate_hours).toBe(2.5)
    expect(v.firstCycleTasks.map((k) => k.title)).toEqual(['Setup'])
    expect((await t.listTemplates(w.manager)).find((x) => x.category === cat)).toMatchObject({ stages: 2, tasks: 3, deliverables: 1, milestones: 1 })

    // Archiving a Stage keeps its rows, without a Stage.
    expect((await t.archiveTemplateStage(w.manager, a.data.id)).ok).toBe(true)
    v = (await t.getTemplate(w.manager, cat))!
    expect(v.stages.map((s) => s.name)).toEqual(['Two'])
    expect(v.tasks.find((k) => k.title === 'Plan')!.stage_id).toBeNull()
    expect(v.deliverables[0].stage_id).toBeNull()
    expect(v.milestones[0].stage_id).toBeNull()
    expect((await t.archiveTemplateStage(w.manager, a.data.id)).ok).toBe(false)

    expect((await t.archiveTemplateTask(w.manager, task.data.id)).ok).toBe(true)
    expect((await t.archiveTemplateDeliverable(w.manager, del.data.id)).ok).toBe(true)
    expect((await t.archiveTemplateMilestone(w.manager, ms.data.id)).ok).toBe(true)
    v = (await t.getTemplate(w.manager, cat))!
    expect(v.deliverables).toEqual([])
    expect(v.milestones).toEqual([])
    expect(v.tasks.map((k) => k.title)).toEqual(['Monthly'])
    const row = await db.get<{ archived_at: string | null }>('SELECT archived_at FROM template_tasks WHERE id = ?', task.data.id)
    expect(row!.archived_at).not.toBeNull()
    const touched = await db.get<{ updated_by: string | null }>('SELECT updated_by FROM templates WHERE category = ?', cat)
    expect(touched!.updated_by).toBe(w.manager.id)
  })
})

describe('copyTemplateInto', () => {
  const seed = {
    category: 'website' as Category,
    defaultKind: 'fixed' as const,
    stages: [{ name: 'Onboarding' }, { name: 'Design' }, { name: 'Build' }],
    tasks: [
      { stage: 'Onboarding', title: 'Kick-off call', due: 'stage:1' },
      { stage: 'Design', title: 'Wireframes', due: 'stage:4' },
    ],
    deliverables: [{ name: 'Home page design', madeIn: 'Design', roundsAgreed: 3 }],
    milestones: [{ name: 'Designs approved', closes: 'Design' }],
  }

  it('copies a Fixed-scope Template', async () => {
    await setTemplate('website', seed as never)
    const ws = await makeWorkstream('website', 'fixed')
    const out = await t.copyTemplateInto({ workstreamId: ws.id, projectId: w.A.id, category: 'website', createdBy: w.manager.id, startOn: '2026-12-07' })
    expect(out.stageIds).toHaveLength(3)
    const stages = await db.all<{ id: string; name: string; started_on: string | null }>('SELECT * FROM workstream_stages WHERE workstream_id = ? ORDER BY sort', ws.id)
    expect(stages.map((s) => s.name)).toEqual(['Onboarding', 'Design', 'Build'])
    expect(stages.map((s) => s.id)).toEqual(out.stageIds)
    expect(stages.map((s) => s.started_on)).toEqual(['2026-12-07', null, null])

    const tasks = await db.all<{ title: string; due_on: string | null; due_rule: string | null; recurring: number; state: string; assignee_id: string | null; stage_id: string }>(
      'SELECT * FROM tasks WHERE workstream_id = ? ORDER BY title', ws.id)
    const kick = tasks.find((k) => k.title === 'Kick-off call')!
    expect(kick).toMatchObject({ due_on: '2026-12-07', due_rule: 'stage:1', state: 'todo', assignee_id: null, stage_id: stages[0].id })
    const wire = tasks.find((k) => k.title === 'Wireframes')!
    expect(wire).toMatchObject({ due_on: null, due_rule: 'stage:4', stage_id: stages[1].id })
    expect(tasks.every((k) => k.recurring === 0)).toBe(true)

    const dels = await db.all<{ stage_id: string; rounds_agreed: number; recurring: number }>('SELECT * FROM deliverables WHERE workstream_id = ?', ws.id)
    expect(dels).toHaveLength(1)
    expect(dels[0]).toMatchObject({ stage_id: stages[1].id, rounds_agreed: 3, recurring: 0 })
    const ms = await db.all<{ due_on: string | null; stage_id: string; recurring: number }>('SELECT * FROM milestones WHERE workstream_id = ?', ws.id)
    expect(ms).toHaveLength(1)
    expect(ms[0]).toMatchObject({ due_on: null, stage_id: stages[1].id, recurring: 0 })

    // Renaming a Template Stage afterwards does not touch the Workstream.
    const first = (await t.getTemplate(w.manager, 'website'))!.stages[0]
    await t.updateTemplateStage(w.manager, first.id, { name: 'Kick-off' })
    const again = await db.get<{ name: string }>('SELECT name FROM workstream_stages WHERE id = ?', out.stageIds[0])
    expect(again!.name).toBe('Onboarding')
  })

  it('copies a Retainer Cycle, with the first-Cycle tasks only the first time', async () => {
    await setTemplate('campaigns', {
      category: 'campaigns',
      defaultKind: 'retainer',
      stages: [{ name: 'Plan' }, { name: 'Run' }],
      tasks: [
        { stage: 'Plan', title: 'Monthly plan', due: 'before:5' },
        { stage: 'Run', title: 'Report', due: 'next:3' },
        { title: 'Set up tracking', due: 'day:10', firstCycleOnly: true },
      ],
      deliverables: [{ name: 'Report deck', madeIn: 'Run' }],
      milestones: [{ name: 'Month closed', closes: 'Run' }],
    } as never)

    const ws = await makeWorkstream('campaigns', 'retainer')
    const first = await t.copyTemplateInto({
      workstreamId: ws.id, projectId: w.A.id, category: 'campaigns', createdBy: w.manager.id, startOn: '2027-01-01',
      cycle: { id: ws.cycle!, month: '2027-01', first: true },
    })
    expect(first.stageIds).toHaveLength(2)
    const rows = await db.all<{ title: string; cycle_id: string | null; recurring: number; due_on: string | null; stage_id: string | null }>(
      'SELECT * FROM tasks WHERE workstream_id = ?', ws.id)
    expect(rows).toHaveLength(3)
    const plan = rows.find((k) => k.title === 'Monthly plan')!
    expect(plan).toMatchObject({ cycle_id: ws.cycle, recurring: 1, due_on: '2027-01-01' }) // before:5 is 27 Dec: held to startOn
    expect(rows.find((k) => k.title === 'Report')).toMatchObject({ cycle_id: ws.cycle, recurring: 1, due_on: '2027-02-03' })
    expect(rows.find((k) => k.title === 'Set up tracking')).toMatchObject({ recurring: 0, due_on: null, stage_id: null })
    expect(await db.all('SELECT 1 FROM deliverables WHERE workstream_id = ? AND recurring = 1 AND cycle_id = ?', ws.id, ws.cycle!)).toHaveLength(1)
    expect(await db.all('SELECT 1 FROM milestones WHERE workstream_id = ? AND recurring = 1 AND cycle_id = ?', ws.id, ws.cycle!)).toHaveLength(1)

    const cycle2 = db.newId()
    await db.run(`INSERT INTO cycles (id, workstream_id, month, starts_on, ends_on, made_by, created_at) VALUES (?, ?, '2027-02', '2027-02-01', '2027-02-28', 'job', ?)`, cycle2, ws.id, '2027-01-25T00:00:00.000Z')
    const second = await t.copyTemplateInto({
      workstreamId: ws.id, projectId: w.A.id, category: 'campaigns', createdBy: w.manager.id, startOn: '2027-02-01',
      cycle: { id: cycle2, month: '2027-02', first: false },
    })
    expect(second.stageIds).toEqual(first.stageIds)
    const rows2 = await db.all<{ title: string }>('SELECT title FROM tasks WHERE cycle_id = ?', cycle2)
    expect(rows2.map((k) => k.title).sort()).toEqual(['Monthly plan', 'Report'])
    expect(await db.all('SELECT 1 FROM workstream_stages WHERE workstream_id = ?', ws.id)).toHaveLength(2)
  })
})

describe('copyTemplateInto: Departments (W14-T5c)', () => {
  /** A subtask under the Template task `parentTitle` of `category`, with a Department (the seed format has no subtasks). */
  async function subtask(category: Category, parentTitle: string, title: string, department: string): Promise<void> {
    const parent = (await db.get<{ id: string; stage_id: string | null }>('SELECT id, stage_id FROM template_tasks WHERE category = ? AND title = ? AND archived_at IS NULL', category, parentTitle))!
    await db.run(
      'INSERT INTO template_tasks (id, category, stage_id, parent_id, title, department, sort) VALUES (?, ?, ?, ?, ?, ?, 9)',
      db.newId(), category, parent.stage_id, parent.id, title, department,
    )
  }
  const departments = async (workstreamId: string) =>
    (await db.all<{ title: string; department: string | null; parent: string | null }>(
      'SELECT t.title, t.department, p.title AS parent FROM tasks t LEFT JOIN tasks p ON p.id = t.parent_id WHERE t.workstream_id = ? ORDER BY t.title',
      workstreamId,
    ))

  it('a Fixed-scope Workstream: each task, subtasks too, carries its Template task\'s Department; none stays none', async () => {
    await setTemplate('brand_experience', {
      category: 'brand_experience', defaultKind: 'fixed', stages: [{ name: 'Plan' }, { name: 'Build' }],
      tasks: [
        { stage: 'Plan', title: 'Site visit', department: 'creative', due: 'stage:1' },
        { stage: 'Build', title: 'Fabrication drawings', department: 'development' },
        { stage: 'Build', title: 'Install day' },
      ],
      deliverables: [], milestones: [],
    } as never)
    await subtask('brand_experience', 'Site visit', 'Measure the walls', 'marketing')
    const ws = await makeWorkstream('brand_experience', 'fixed')
    await t.copyTemplateInto({ workstreamId: ws.id, projectId: w.A.id, category: 'brand_experience', createdBy: w.manager.id, startOn: '2026-12-07' })
    expect(await departments(ws.id)).toEqual([
      { title: 'Fabrication drawings', department: 'development', parent: null },
      { title: 'Install day', department: null, parent: null },
      { title: 'Measure the walls', department: 'marketing', parent: 'Site visit' },
      { title: 'Site visit', department: 'creative', parent: null },
    ])
  })

  it("a Retainer's first Cycle: the repeating tasks and the first-Cycle set-up task carry theirs", async () => {
    await setTemplate('performance_marketing', {
      category: 'performance_marketing', defaultKind: 'retainer', stages: [{ name: 'Plan' }, { name: 'Run' }],
      tasks: [
        { stage: 'Plan', title: 'Media plan', department: 'marketing', due: 'before:5' },
        { stage: 'Run', title: 'Ad creatives', department: 'creative', due: 'day:10' },
        { title: 'Pixel set-up', department: 'development', firstCycleOnly: true },
      ],
      deliverables: [], milestones: [],
    } as never)
    await subtask('performance_marketing', 'Ad creatives', 'Resize for stories', 'creative')
    const ws = await makeWorkstream('performance_marketing', 'retainer')
    await t.copyTemplateInto({
      workstreamId: ws.id, projectId: w.A.id, category: 'performance_marketing', createdBy: w.manager.id, startOn: '2027-01-01',
      cycle: { id: ws.cycle!, month: '2027-01', first: true },
    })
    expect(await departments(ws.id)).toEqual([
      { title: 'Ad creatives', department: 'creative', parent: null },
      { title: 'Media plan', department: 'marketing', parent: null },
      { title: 'Pixel set-up', department: 'development', parent: null },
      { title: 'Resize for stories', department: 'creative', parent: 'Ad creatives' },
    ])
  })
})

describe('wrong-shaped arguments', () => {
  it('answers not found for an id, and its own sentence for an input, that is not what it should be; throws nothing', async () => {
    // What a tampered call to a server action can send (none at all arrives as undefined).
    const ids: unknown[] = [undefined, null, 5, {}, [], 'x'.repeat(5000)]
    const inputs: unknown[] = [undefined, 'text', null, []]
    const me = w.manager
    await empty('website')
    const stage = await t.addTemplateStage(me, 'website', { name: 'Discovery' })
    const task = await t.addTemplateTask(me, 'website', { title: 'Kick-off call' })
    const deliverable = await t.addTemplateDeliverable(me, 'website', { name: 'Wireframe set' })
    const milestone = await t.addTemplateMilestone(me, 'website', { name: 'Site live' })
    const id = (r: unknown) => (r as { data: { id: string } }).data.id
    const MISSING = { ok: false, error: 'That was not found.' }
    const BAD = { ok: false, error: 'Give it a name of 1 to 120 characters.' }
    const byId: [string, (bad: string) => Promise<unknown>][] = [
      ['setTemplateKind', (bad) => t.setTemplateKind(me, bad as Category, 'fixed')],
      ['addTemplateStage', (bad) => t.addTemplateStage(me, bad as Category, { name: 'Extra' })],
      ['updateTemplateStage', (bad) => t.updateTemplateStage(me, bad, { name: 'Renamed' })],
      ['moveTemplateStage', (bad) => t.moveTemplateStage(me, bad, 0)],
      ['archiveTemplateStage', (bad) => t.archiveTemplateStage(me, bad)],
      ['addTemplateTask', (bad) => t.addTemplateTask(me, bad as Category, { title: 'Extra' })],
      ['updateTemplateTask', (bad) => t.updateTemplateTask(me, bad, { title: 'Renamed' })],
      ['archiveTemplateTask', (bad) => t.archiveTemplateTask(me, bad)],
      ['addTemplateDeliverable', (bad) => t.addTemplateDeliverable(me, bad as Category, { name: 'Extra' })],
      ['updateTemplateDeliverable', (bad) => t.updateTemplateDeliverable(me, bad, { name: 'Renamed' })],
      ['archiveTemplateDeliverable', (bad) => t.archiveTemplateDeliverable(me, bad)],
      ['addTemplateMilestone', (bad) => t.addTemplateMilestone(me, bad as Category, { name: 'Extra' })],
      ['updateTemplateMilestone', (bad) => t.updateTemplateMilestone(me, bad, { name: 'Renamed' })],
      ['archiveTemplateMilestone', (bad) => t.archiveTemplateMilestone(me, bad)],
    ]
    const byInput: [string, (bad: never) => Promise<unknown>][] = [
      ['addTemplateStage', (bad) => t.addTemplateStage(me, 'website', bad)],
      ['updateTemplateStage', (bad) => t.updateTemplateStage(me, id(stage), bad)],
      ['addTemplateTask', (bad) => t.addTemplateTask(me, 'website', bad)],
      ['updateTemplateTask', (bad) => t.updateTemplateTask(me, id(task), bad)],
      ['addTemplateDeliverable', (bad) => t.addTemplateDeliverable(me, 'website', bad)],
      ['updateTemplateDeliverable', (bad) => t.updateTemplateDeliverable(me, id(deliverable), bad)],
      ['addTemplateMilestone', (bad) => t.addTemplateMilestone(me, 'website', bad)],
      ['updateTemplateMilestone', (bad) => t.updateTemplateMilestone(me, id(milestone), bad)],
    ]
    const rowsNow = async () =>
      JSON.stringify(await Promise.all(['templates', 'template_stages', 'template_tasks', 'template_deliverables', 'template_milestones'].map((x) => db.all(`SELECT * FROM ${x} ORDER BY 1`))))
    const was = await rowsNow()
    for (const [name, call] of byId) {
      for (const bad of ids) expect(await call(bad as string), `${name}(${JSON.stringify(bad)?.slice(0, 12)})`).toEqual(MISSING)
    }
    for (const [name, call] of byInput) {
      for (const bad of inputs) expect(await call(bad as never), `${name}(${JSON.stringify(bad)})`).toEqual(BAD)
    }
    expect(await rowsNow()).toBe(was)
  })

  it('an input object without its title or name is refused with the name sentence; throws nothing, adds no row', async () => {
    const me = w.manager
    await empty('website')
    const BAD = { ok: false, error: 'Give it a name of 1 to 120 characters.' }
    const rowsNow = async () =>
      JSON.stringify(await Promise.all(['template_stages', 'template_tasks', 'template_deliverables', 'template_milestones'].map((x) => db.all(`SELECT * FROM ${x} ORDER BY 1`))))
    const was = await rowsNow()
    for (const bad of [{}, { id: 'x' }]) {
      expect(await t.addTemplateStage(me, 'website', bad as never), `addTemplateStage(${JSON.stringify(bad)})`).toEqual(BAD)
      expect(await t.addTemplateTask(me, 'website', bad as never), `addTemplateTask(${JSON.stringify(bad)})`).toEqual(BAD)
      expect(await t.addTemplateDeliverable(me, 'website', bad as never), `addTemplateDeliverable(${JSON.stringify(bad)})`).toEqual(BAD)
      expect(await t.addTemplateMilestone(me, 'website', bad as never), `addTemplateMilestone(${JSON.stringify(bad)})`).toEqual(BAD)
    }
    expect(await rowsNow()).toBe(was)
  })
})
