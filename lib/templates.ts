// Templates: the starting Stages, tasks, Deliverables and Milestones of each Category (docs/templates.md).
//   await listTemplates(viewer)                       seven entries in CATEGORIES order; [] unless Admin or Manager
//   await getTemplate(viewer, 'website')              the live rows of one Template; null unless Admin or Manager
//   await addTemplateTask(actor, 'website', { title: 'Wireframes', stageId, due: '4' })     Result<{ id }>
//   await copyTemplateInto({ workstreamId, projectId, category, createdBy, startOn })        no permission check
// A Workstream copies its Template when it is made and is independent of it afterwards. Nothing is deleted: rows are
// archived. Operations check `templates.edit` first, validate, write inside tx() and record who edited.
import { all, get, newId, now, run, tx } from './db'
import { can } from './access'
import { audit } from './audit'
import { dueFromRule, parseDue, type DueKind } from './duerules'
import {
  CATEGORIES,
  CATEGORIES_LABEL,
  DEPARTMENTS,
  PRIORITIES,
  WORKSTREAM_KINDS,
  type Category,
  type Department,
  type Priority,
  type WorkstreamKind,
} from './domain'
import type {
  Result,
  TemplateDeliverable,
  TemplateMilestone,
  TemplateStage,
  TemplateTask,
  User,
} from './types'

const NOT_ALLOWED = 'You cannot do that.'
const NOT_FOUND = 'That was not found.'
const BAD_DUE = 'Write the day as a number, or "Next 3" for a retainer.'
const BAD_NAME = 'Give it a name of 1 to 120 characters.'

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const ok = <T>(data: T): { ok: true; data: T } => ({ ok: true, data })

export type TemplateSummary = {
  category: Category
  default_kind: WorkstreamKind
  stages: number
  tasks: number
  deliverables: number
  milestones: number
}

export type TemplateView = {
  category: Category
  default_kind: WorkstreamKind
  stages: TemplateStage[]
  /** Tasks made in every Cycle, or all the tasks of a Fixed-scope Workstream. */
  tasks: TemplateTask[]
  /** Retainer tasks made in the first Cycle only. */
  firstCycleTasks: TemplateTask[]
  deliverables: TemplateDeliverable[]
  milestones: TemplateMilestone[]
}

const mayRead = (viewer: User | null | undefined) => can(viewer, 'templates.edit')

// ---- reads ----------------------------------------------------------------------------------------------------

export async function listTemplates(viewer: User): Promise<TemplateSummary[]> {
  if (!mayRead(viewer)) return []
  const rows = await all<{ category: Category; default_kind: WorkstreamKind; stages: number; tasks: number; deliverables: number; milestones: number }>(
    `SELECT t.category, t.default_kind,
            (SELECT count(*)::int FROM template_stages x WHERE x.category = t.category AND x.archived_at IS NULL) AS stages,
            (SELECT count(*)::int FROM template_tasks x WHERE x.category = t.category AND x.archived_at IS NULL) AS tasks,
            (SELECT count(*)::int FROM template_deliverables x WHERE x.category = t.category AND x.archived_at IS NULL) AS deliverables,
            (SELECT count(*)::int FROM template_milestones x WHERE x.category = t.category AND x.archived_at IS NULL) AS milestones
       FROM templates t`,
  )
  const by = new Map(rows.map((r) => [r.category, r]))
  return CATEGORIES.map((category) => by.get(category) ?? { category, default_kind: 'fixed' as const, stages: 0, tasks: 0, deliverables: 0, milestones: 0 })
}

type TaskRow = Omit<TemplateTask, 'estimate_hours'> & { estimate_hours: string | number | null }
const taskOf = (r: TaskRow): TemplateTask => ({ ...r, estimate_hours: r.estimate_hours === null ? null : Number(r.estimate_hours) })

export async function getTemplate(viewer: User, category: Category): Promise<TemplateView | null> {
  if (!mayRead(viewer) || !CATEGORIES.includes(category)) return null
  const t = await get<{ default_kind: WorkstreamKind }>('SELECT default_kind FROM templates WHERE category = ?', category)
  const live = (table: string) => all<never>(`SELECT * FROM ${table} WHERE category = ? AND archived_at IS NULL ORDER BY sort, id`, category)
  const [stages, taskRows, deliverables, milestones] = await Promise.all([
    live('template_stages') as Promise<TemplateStage[]>,
    live('template_tasks') as Promise<TaskRow[]>,
    live('template_deliverables') as Promise<TemplateDeliverable[]>,
    live('template_milestones') as Promise<TemplateMilestone[]>,
  ])
  const tasks = taskRows.map(taskOf)
  return {
    category,
    default_kind: t?.default_kind ?? 'fixed',
    stages,
    tasks: tasks.filter((k) => k.first_cycle_only === 0),
    firstCycleTasks: tasks.filter((k) => k.first_cycle_only === 1),
    deliverables,
    milestones,
  }
}

// ---- operations -----------------------------------------------------------------------------------------------

const nameOk = (s: unknown): s is string => typeof s === 'string' && s.trim().length >= 1 && s.trim().length <= 120
/** A tampered call to a server action may send anything: an id is text, an input is a plain object. */
const isId = (v: unknown): v is string => typeof v === 'string'
const isInput = (v: unknown): boolean => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (s: string | null | undefined): string | null => (s && s.trim() ? s.trim() : null)

/** Makes the Template row if missing, and stamps who edited and when. */
async function touch(actor: User, category: Category): Promise<void> {
  await run(
    `INSERT INTO templates (category, default_kind, updated_at, updated_by) VALUES (?, 'fixed', ?, ?)
     ON CONFLICT (category) DO UPDATE SET updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`,
    category,
    now(),
    actor.id,
  )
}

async function kindOf(category: Category): Promise<DueKind> {
  const t = await get<{ default_kind: WorkstreamKind }>('SELECT default_kind FROM templates WHERE category = ?', category)
  return t?.default_kind === 'retainer' ? 'retainer' : 'fixed'
}

async function nextSort(table: string, category: Category): Promise<number> {
  const r = await get<{ n: number }>(`SELECT COALESCE(max(sort) + 1, 0)::int AS n FROM ${table} WHERE category = ?`, category)
  return r?.n ?? 0
}

/** A Stage id given by the caller must be a live Stage of the same Template. */
async function stageFits(category: Category, stageId: string | null | undefined): Promise<boolean> {
  if (stageId === null || stageId === undefined) return true
  return !!(await get('SELECT 1 FROM template_stages WHERE id = ? AND category = ? AND archived_at IS NULL', stageId, category))
}

const done = async (actor: User, what: string, category: Category, detail?: string | null): Promise<void> => {
  await audit(actor, what, `${CATEGORIES_LABEL[category]}${detail ? `: ${detail}` : ''}`)
}

export async function setTemplateKind(actor: User, category: Category, kind: WorkstreamKind): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!CATEGORIES.includes(category)) return fail(NOT_FOUND)
  if (!WORKSTREAM_KINDS.includes(kind)) return fail('Choose Fixed-scope or Retainer.')
  await tx(async () => {
    await touch(actor, category)
    await run('UPDATE templates SET default_kind = ? WHERE category = ?', kind, category)
  })
  await done(actor, 'Changed a Template', category, kind)
  return ok(null)
}

// Stages

export type StageInput = { name: string; whatHappens?: string | null; finishedWhen?: string | null }

export async function addTemplateStage(actor: User, category: Category, input: StageInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!CATEGORIES.includes(category)) return fail(NOT_FOUND)
  if (!nameOk(input?.name)) return fail(BAD_NAME)
  const id = newId()
  await tx(async () => {
    await touch(actor, category)
    await run(
      'INSERT INTO template_stages (id, category, name, what_happens, finished_when, sort) VALUES (?, ?, ?, ?, ?, ?)',
      id, category, input.name.trim(), text(input.whatHappens), text(input.finishedWhen), await nextSort('template_stages', category),
    )
  })
  await done(actor, 'Added a Template Stage', category, input.name.trim())
  return ok({ id })
}

export async function updateTemplateStage(actor: User, stageId: string, patch: Partial<StageInput>): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!isId(stageId)) return fail(NOT_FOUND)
  const row = await get<TemplateStage>('SELECT * FROM template_stages WHERE id = ? AND archived_at IS NULL', stageId)
  if (!row) return fail(NOT_FOUND)
  if (!isInput(patch)) return fail(BAD_NAME)
  if ('name' in patch && !nameOk(patch.name)) return fail(BAD_NAME)
  await tx(async () => {
    await touch(actor, row.category)
    await run(
      'UPDATE template_stages SET name = ?, what_happens = ?, finished_when = ? WHERE id = ?',
      'name' in patch ? patch.name!.trim() : row.name,
      'whatHappens' in patch ? text(patch.whatHappens) : row.what_happens,
      'finishedWhen' in patch ? text(patch.finishedWhen) : row.finished_when,
      stageId,
    )
  })
  await done(actor, 'Edited a Template Stage', row.category, row.name)
  return ok(null)
}

export async function moveTemplateStage(actor: User, stageId: string, toIndex: number): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!isId(stageId)) return fail(NOT_FOUND)
  const row = await get<TemplateStage>('SELECT * FROM template_stages WHERE id = ? AND archived_at IS NULL', stageId)
  if (!row) return fail(NOT_FOUND)
  if (!Number.isInteger(toIndex)) return fail('Choose a place in the list.')
  await tx(async () => {
    const ids = (await all<{ id: string }>('SELECT id FROM template_stages WHERE category = ? AND archived_at IS NULL ORDER BY sort, id', row.category)).map((r) => r.id)
    ids.splice(ids.indexOf(stageId), 1)
    ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, stageId)
    for (const [i, id] of ids.entries()) await run('UPDATE template_stages SET sort = ? WHERE id = ?', i, id)
    await touch(actor, row.category)
  })
  await done(actor, 'Reordered Template Stages', row.category, row.name)
  return ok(null)
}

/** Archives the Stage; its tasks, Deliverables and Milestones keep going with no Stage. */
export async function archiveTemplateStage(actor: User, stageId: string): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!isId(stageId)) return fail(NOT_FOUND)
  const row = await get<TemplateStage>('SELECT * FROM template_stages WHERE id = ? AND archived_at IS NULL', stageId)
  if (!row) return fail(NOT_FOUND)
  await tx(async () => {
    await run('UPDATE template_stages SET archived_at = ? WHERE id = ?', now(), stageId)
    for (const table of ['template_tasks', 'template_deliverables', 'template_milestones']) {
      await run(`UPDATE ${table} SET stage_id = NULL WHERE stage_id = ?`, stageId)
    }
    await touch(actor, row.category)
  })
  await done(actor, 'Removed a Template Stage', row.category, row.name)
  return ok(null)
}

// Tasks

export type TaskInput = {
  title: string
  stageId?: string | null
  department?: Department | null
  /** What a person types: "4", "12", "-5" or "Next 3". */
  due?: string | null
  firstCycleOnly?: boolean
  parentId?: string | null
  priority?: Priority
  estimateHours?: number | null
  description?: string | null
}

async function checkTask(category: Category, p: Partial<TaskInput>, selfId?: string): Promise<{ error?: string; rule?: string | null }> {
  if ('title' in p && !nameOk(p.title)) return { error: BAD_NAME }
  if (!(await stageFits(category, p.stageId))) return { error: NOT_FOUND }
  if (p.department != null && !DEPARTMENTS.includes(p.department)) return { error: 'Choose Creative, Marketing or Development.' }
  if (p.priority != null && !PRIORITIES.includes(p.priority)) return { error: 'Choose a priority from the list.' }
  if (p.estimateHours != null && !(typeof p.estimateHours === 'number' && p.estimateHours >= 0 && p.estimateHours <= 9999)) {
    return { error: 'Write the estimate as hours, for example 2.5.' }
  }
  if (p.parentId != null) {
    if (p.parentId === selfId) return { error: NOT_FOUND }
    const parent = await get<{ parent_id: string | null }>('SELECT parent_id FROM template_tasks WHERE id = ? AND category = ? AND archived_at IS NULL', p.parentId, category)
    if (!parent || parent.parent_id) return { error: NOT_FOUND }
  }
  let rule: string | null | undefined
  if ('due' in p) {
    const parsed = parseDue(p.due, await kindOf(category))
    if (parsed === 'invalid') return { error: BAD_DUE }
    rule = parsed
  }
  return { rule }
}

export async function addTemplateTask(actor: User, category: Category, input: TaskInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!CATEGORIES.includes(category)) return fail(NOT_FOUND)
  if (!isInput(input) || !nameOk(input.title)) return fail(BAD_NAME)
  const v = await checkTask(category, { ...input, due: input.due ?? null })
  if (v.error) return fail(v.error)
  const id = newId()
  await tx(async () => {
    await touch(actor, category)
    await run(
      `INSERT INTO template_tasks (id, category, stage_id, parent_id, title, description, priority, estimate_hours, due_rule,
                                   first_cycle_only, department, sort)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, category, input.stageId ?? null, input.parentId ?? null, input.title.trim(), text(input.description), input.priority ?? 'normal',
      input.estimateHours ?? null, v.rule ?? null, input.firstCycleOnly ? 1 : 0, input.department ?? null, await nextSort('template_tasks', category),
    )
  })
  await done(actor, 'Added a Template task', category, input.title.trim())
  return ok({ id })
}

export async function updateTemplateTask(actor: User, taskId: string, patch: Partial<TaskInput>): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!isId(taskId)) return fail(NOT_FOUND)
  const row = await get<TaskRow>('SELECT * FROM template_tasks WHERE id = ? AND archived_at IS NULL', taskId)
  if (!row) return fail(NOT_FOUND)
  if (!isInput(patch)) return fail(BAD_NAME)
  const v = await checkTask(row.category, patch, taskId)
  if (v.error) return fail(v.error)
  const has = (k: keyof TaskInput) => k in patch
  await tx(async () => {
    await touch(actor, row.category)
    await run(
      `UPDATE template_tasks SET title = ?, stage_id = ?, parent_id = ?, description = ?, priority = ?, estimate_hours = ?,
              due_rule = ?, first_cycle_only = ?, department = ? WHERE id = ?`,
      has('title') ? patch.title!.trim() : row.title,
      has('stageId') ? (patch.stageId ?? null) : row.stage_id,
      has('parentId') ? (patch.parentId ?? null) : row.parent_id,
      has('description') ? text(patch.description) : row.description,
      has('priority') ? (patch.priority ?? 'normal') : row.priority,
      has('estimateHours') ? (patch.estimateHours ?? null) : row.estimate_hours,
      has('due') ? (v.rule ?? null) : row.due_rule,
      has('firstCycleOnly') ? (patch.firstCycleOnly ? 1 : 0) : row.first_cycle_only,
      has('department') ? (patch.department ?? null) : row.department,
      taskId,
    )
  })
  await done(actor, 'Edited a Template task', row.category, row.title)
  return ok(null)
}

export async function archiveTemplateTask(actor: User, taskId: string): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!isId(taskId)) return fail(NOT_FOUND)
  const row = await get<TemplateTask>('SELECT * FROM template_tasks WHERE id = ? AND archived_at IS NULL', taskId)
  if (!row) return fail(NOT_FOUND)
  await tx(async () => {
    const at = now()
    await run('UPDATE template_tasks SET archived_at = ? WHERE id = ? OR parent_id = ?', at, taskId, taskId)
    await touch(actor, row.category)
  })
  await done(actor, 'Removed a Template task', row.category, row.title)
  return ok(null)
}

// Deliverables

export type DeliverableInput = { name: string; stageId?: string | null; roundsAgreed?: number; description?: string | null }

async function checkDeliverable(category: Category, p: Partial<DeliverableInput>): Promise<string | null> {
  if ('name' in p && !nameOk(p.name)) return BAD_NAME
  if (!(await stageFits(category, p.stageId))) return NOT_FOUND
  if (p.roundsAgreed != null && !(Number.isInteger(p.roundsAgreed) && p.roundsAgreed >= 0 && p.roundsAgreed <= 20)) {
    return 'Write the revision rounds as a whole number, 0 or more.'
  }
  return null
}

export async function addTemplateDeliverable(actor: User, category: Category, input: DeliverableInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!CATEGORIES.includes(category)) return fail(NOT_FOUND)
  if (!isInput(input) || !nameOk(input.name)) return fail(BAD_NAME)
  const bad = await checkDeliverable(category, input)
  if (bad) return fail(bad)
  const id = newId()
  await tx(async () => {
    await touch(actor, category)
    await run(
      'INSERT INTO template_deliverables (id, category, name, description, stage_id, rounds_agreed, sort) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, category, input.name.trim(), text(input.description), input.stageId ?? null, input.roundsAgreed ?? 2, await nextSort('template_deliverables', category),
    )
  })
  await done(actor, 'Added a Template Deliverable', category, input.name.trim())
  return ok({ id })
}

export async function updateTemplateDeliverable(actor: User, id: string, patch: Partial<DeliverableInput>): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!isId(id)) return fail(NOT_FOUND)
  const row = await get<TemplateDeliverable>('SELECT * FROM template_deliverables WHERE id = ? AND archived_at IS NULL', id)
  if (!row) return fail(NOT_FOUND)
  if (!isInput(patch)) return fail(BAD_NAME)
  const bad = await checkDeliverable(row.category, patch)
  if (bad) return fail(bad)
  await tx(async () => {
    await touch(actor, row.category)
    await run(
      'UPDATE template_deliverables SET name = ?, description = ?, stage_id = ?, rounds_agreed = ? WHERE id = ?',
      'name' in patch ? patch.name!.trim() : row.name,
      'description' in patch ? text(patch.description) : row.description,
      'stageId' in patch ? (patch.stageId ?? null) : row.stage_id,
      'roundsAgreed' in patch ? (patch.roundsAgreed ?? 2) : row.rounds_agreed,
      id,
    )
  })
  await done(actor, 'Edited a Template Deliverable', row.category, row.name)
  return ok(null)
}

export async function archiveTemplateDeliverable(actor: User, id: string): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!isId(id)) return fail(NOT_FOUND)
  const row = await get<TemplateDeliverable>('SELECT * FROM template_deliverables WHERE id = ? AND archived_at IS NULL', id)
  if (!row) return fail(NOT_FOUND)
  await tx(async () => {
    await run('UPDATE template_deliverables SET archived_at = ? WHERE id = ?', now(), id)
    await touch(actor, row.category)
  })
  await done(actor, 'Removed a Template Deliverable', row.category, row.name)
  return ok(null)
}

// Milestones

export type MilestoneInput = { name: string; stageId?: string | null; whenNote?: string | null }

async function checkMilestone(category: Category, p: Partial<MilestoneInput>): Promise<string | null> {
  if ('name' in p && !nameOk(p.name)) return BAD_NAME
  if (!(await stageFits(category, p.stageId))) return NOT_FOUND
  return null
}

export async function addTemplateMilestone(actor: User, category: Category, input: MilestoneInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!CATEGORIES.includes(category)) return fail(NOT_FOUND)
  if (!isInput(input) || !nameOk(input.name)) return fail(BAD_NAME)
  const bad = await checkMilestone(category, input)
  if (bad) return fail(bad)
  const id = newId()
  await tx(async () => {
    await touch(actor, category)
    await run(
      'INSERT INTO template_milestones (id, category, name, stage_id, when_note, sort) VALUES (?, ?, ?, ?, ?, ?)',
      id, category, input.name.trim(), input.stageId ?? null, text(input.whenNote), await nextSort('template_milestones', category),
    )
  })
  await done(actor, 'Added a Template Milestone', category, input.name.trim())
  return ok({ id })
}

export async function updateTemplateMilestone(actor: User, id: string, patch: Partial<MilestoneInput>): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!isId(id)) return fail(NOT_FOUND)
  const row = await get<TemplateMilestone>('SELECT * FROM template_milestones WHERE id = ? AND archived_at IS NULL', id)
  if (!row) return fail(NOT_FOUND)
  if (!isInput(patch)) return fail(BAD_NAME)
  const bad = await checkMilestone(row.category, patch)
  if (bad) return fail(bad)
  await tx(async () => {
    await touch(actor, row.category)
    await run(
      'UPDATE template_milestones SET name = ?, stage_id = ?, when_note = ? WHERE id = ?',
      'name' in patch ? patch.name!.trim() : row.name,
      'stageId' in patch ? (patch.stageId ?? null) : row.stage_id,
      'whenNote' in patch ? text(patch.whenNote) : row.when_note,
      id,
    )
  })
  await done(actor, 'Edited a Template Milestone', row.category, row.name)
  return ok(null)
}

export async function archiveTemplateMilestone(actor: User, id: string): Promise<Result> {
  if (!can(actor, 'templates.edit')) return fail(NOT_ALLOWED)
  if (!isId(id)) return fail(NOT_FOUND)
  const row = await get<TemplateMilestone>('SELECT * FROM template_milestones WHERE id = ? AND archived_at IS NULL', id)
  if (!row) return fail(NOT_FOUND)
  await tx(async () => {
    await run('UPDATE template_milestones SET archived_at = ? WHERE id = ?', now(), id)
    await touch(actor, row.category)
  })
  await done(actor, 'Removed a Template Milestone', row.category, row.name)
  return ok(null)
}

// ---- copy into a Workstream -----------------------------------------------------------------------------------

export type CopyInput = {
  workstreamId: string
  projectId: string
  category: Category
  createdBy: string
  /** The day the work starts: the first Stage's start (Fixed-scope) or the earliest date a Cycle task may fall on. */
  startOn: string
  /** Given for a Retainer's Cycle; `first` also brings the "first Cycle only" tasks. */
  cycle?: { id: string; month: string; first: boolean }
}

/**
 * Copies the Template's rows into a Workstream. No permission check: T15 and T21 call it inside their own transactions.
 * Answers the Workstream's Stage ids in order.
 */
export async function copyTemplateInto(input: CopyInput): Promise<{ stageIds: string[] }> {
  const { workstreamId, projectId, category, createdBy, startOn, cycle } = input
  return tx(async () => {
    const at = now()
    const live = (table: string) => all<never>(`SELECT * FROM ${table} WHERE category = ? AND archived_at IS NULL ORDER BY sort, id`, category)
    const [tStages, tTasks, tDeliverables, tMilestones] = await Promise.all([
      live('template_stages') as Promise<TemplateStage[]>,
      live('template_tasks') as Promise<TaskRow[]>,
      live('template_deliverables') as Promise<TemplateDeliverable[]>,
      live('template_milestones') as Promise<TemplateMilestone[]>,
    ])

    // Stages: only when the Workstream has none yet.
    const stageMap = new Map<string, string>()
    const stageIds = (await all<{ id: string }>('SELECT id FROM workstream_stages WHERE workstream_id = ? ORDER BY sort, created_at', workstreamId)).map((r) => r.id)
    let firstStageId: string | null = null
    if (stageIds.length === 0) {
      for (const [i, s] of tStages.entries()) {
        const id = newId()
        stageMap.set(s.id, id)
        stageIds.push(id)
        if (i === 0) firstStageId = id
        await run(
          `INSERT INTO workstream_stages (id, workstream_id, name, what_happens, finished_when, sort, started_on, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          id, workstreamId, s.name, s.what_happens, s.finished_when, i, !cycle && i === 0 ? startOn : null, at,
        )
      }
    } else {
      // Stages already there: match the Template's by name, in order.
      const names = await all<{ id: string; name: string }>('SELECT id, name FROM workstream_stages WHERE workstream_id = ?', workstreamId)
      for (const s of tStages) {
        const hit = names.find((n) => n.name === s.name)
        if (hit) stageMap.set(s.id, hit.id)
      }
      firstStageId = tStages[0] ? (stageMap.get(tStages[0].id) ?? null) : null
    }

    // Deliverables and Milestones.
    for (const [i, d] of tDeliverables.entries()) {
      await run(
        `INSERT INTO deliverables (id, workstream_id, cycle_id, stage_id, name, description, rounds_agreed, recurring, sort, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(), workstreamId, cycle?.id ?? null, d.stage_id ? (stageMap.get(d.stage_id) ?? null) : null, d.name, d.description, d.rounds_agreed,
        cycle ? 1 : 0, i, createdBy, at,
      )
    }
    for (const [i, m] of tMilestones.entries()) {
      await run(
        `INSERT INTO milestones (id, workstream_id, cycle_id, stage_id, name, note, recurring, sort, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(), workstreamId, cycle?.id ?? null, m.stage_id ? (stageMap.get(m.stage_id) ?? null) : null, m.name, m.when_note,
        cycle ? 1 : 0, i, createdBy, at,
      )
    }

    // Tasks: parents before their subtasks. The "first Cycle only" set-up tasks come into a Retainer's first Cycle, and
    // into a Fixed-scope Workstream as ordinary tasks (its Template may be a Retainer's).
    const want = tTasks.filter((k) => (k.first_cycle_only === 1 ? !cycle || cycle.first : true))
    const ids = new Map<string, string>()
    const ordered = [...want.filter((k) => !k.parent_id), ...want.filter((k) => k.parent_id)]
    for (const k of ordered) {
      const firstOnly = k.first_cycle_only === 1 && !!cycle
      const id = newId()
      ids.set(k.id, id)
      let due: string | null = null
      let stage: string | null = null
      if (!firstOnly) {
        stage = k.stage_id ? (stageMap.get(k.stage_id) ?? null) : null
        const fromStage = stage && stage === firstStageId
        // A `stage:N` rule counts from the first Stage's start, a Cycle's too (its Template may be a Fixed-scope
        // one's); `day:`, `before:` and `next:` need a Cycle's month, so they stay undated in a Fixed-scope Workstream.
        if (cycle && !k.due_rule?.startsWith('stage:')) due = dueFromRule(k.due_rule, { cycleMonth: cycle.month, notBefore: startOn })
        else if (fromStage) due = dueFromRule(k.due_rule, { stageStart: startOn })
      }
      await run(
        `INSERT INTO tasks (id, project_id, workstream_id, cycle_id, stage_id, parent_id, title, description, priority, due_on, due_rule,
                            estimate_hours, recurring, sort, department, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, projectId, workstreamId, cycle?.id ?? null, stage, k.parent_id ? (ids.get(k.parent_id) ?? null) : null, k.title, k.description,
        k.priority, due, firstOnly ? null : k.due_rule, k.estimate_hours, cycle && !firstOnly ? 1 : 0, k.sort, k.department ?? null, createdBy, at,
      )
    }
    return { stageIds }
  })
}
