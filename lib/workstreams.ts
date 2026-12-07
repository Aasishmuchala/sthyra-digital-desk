// Workstreams: the work of one Category inside a Project (docs/adr/0001). Its Stages, its current Stage, Blocked, its
// Milestones and a Retainer's first Cycle. A Fixed-scope Workstream's current Stage is workstreams.stage_id; a
// Retainer's is its Cycle's (cycles.stage_id), and each Cycle moves through the Stages on its own.
//   const made = await addWorkstream(actor, projectId, { category: 'website' })       Result<{ id }>
//   await advanceStage(actor, workstreamId)          the screen's "Move to next stage"
//   const page = await workstreamDetail(viewer, id)  null when missing or hidden
// Every operation needs `workstream.edit` on a Project the actor may see: a hidden or missing one answers "not found"
// first, so a guess learns nothing. Each writes inside tx(), which nests, so a caller may wrap several in its own.
import { z } from 'zod'
import { all, get, newId, now, run, tx } from './db'
import { can, cycleFor, milestoneFor, projectFor, workstreamFor, type Found } from './access'
import { audit, record } from './audit'
import { CURRENT_CYCLE_ORDER, currentCycleOf, cycleMonthOf } from './cycle-rule'
import { workstreamDelayed, workstreamLate, type Late } from './delayed'
import { CATEGORIES, CATEGORIES_LABEL, WORKSTREAM_KINDS, type Category, type DeliverableState, type WorkstreamKind } from './domain'
import { dueFromRule } from './duerules'
import { today } from './format'
import { workstreamBlocked } from './notify/events'
import { workstreamProgress } from './progress'
import { addMember } from './projects'
import { copyTemplateInto } from './templates'
import type { Cycle, Milestone, Project, Result, User, Workstream, WorkstreamStage } from './types'

const NOT_ALLOWED = 'You cannot do that.'
const NOT_FOUND = 'That was not found.'
const BAD_DATE = 'Write the date as day, month and year.'
const BAD_NAME = 'Give it a name of 1 to 120 characters.'
const NO_END = 'A retainer has no end date.'
const REOPEN_FIRST = 'Reopen the workstream first.'
const RETAINER_FINISH = 'A retainer is ended, not finished.'

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const ok = <T>(data: T): { ok: true; data: T } => ({ ok: true, data })

// ---- pure helpers ---------------------------------------------------------------------------------------------

/** The calendar month of a day: '2027-01-18' → '2027-01'. */
export function monthOf(date: string): string {
  return date.slice(0, 7)
}

/** The first and last day of a calendar month 'YYYY-MM'. */
export function cycleBounds(month: string): { startsOn: string; endsOn: string } {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { startsOn: `${month}-01`, endsOn: `${month}-${String(last).padStart(2, '0')}` }
}

// ---- finding and checking -------------------------------------------------------------------------------------

/** Found and visible first ("not found" for both), then allowed. */
async function editable<F extends Found<unknown>>(actor: User, found: Promise<F | null>): Promise<Result<F>> {
  const hit = await found
  if (!hit) return fail(NOT_FOUND)
  if (!can(actor, 'workstream.edit')) return fail(NOT_ALLOWED)
  return ok(hit)
}

/** A Workstream Stage with its Workstream and Project, when `viewer` may see that Project. */
async function stageFor(id: string, viewer: User): Promise<(Found<Workstream> & { stage: WorkstreamStage }) | null> {
  if (typeof id !== 'string') return null
  const stage = await get<WorkstreamStage>('SELECT * FROM workstream_stages WHERE id = ?', id)
  if (!stage) return null
  const found = await workstreamFor(stage.workstream_id, viewer)
  return found ? { ...found, stage } : null
}

/** Every Stage of a Workstream, skipped ones too, in order. */
const stagesOf = (workstreamId: string) =>
  all<WorkstreamStage>('SELECT * FROM workstream_stages WHERE workstream_id = ? ORDER BY sort, created_at, id', workstreamId)

/** The next live Stage after `currentId` (the first live one when there is no current Stage); null when none. */
function nextLive(stages: WorkstreamStage[], currentId: string | null): WorkstreamStage | null {
  const at = currentId ? stages.findIndex((s) => s.id === currentId) : -1
  return stages.slice(at + 1).find((s) => !s.skipped) ?? null
}

/** A Retainer's current Cycle (lib/cycle-rule.ts): the one for the month of `on`, else the latest. */
async function currentCycle(workstreamId: string, on: string): Promise<Cycle | null> {
  const row = await get<Cycle>(
    `SELECT * FROM cycles c WHERE c.workstream_id = ? ORDER BY ${CURRENT_CYCLE_ORDER} LIMIT 1`,
    workstreamId,
    cycleMonthOf(on),
  )
  return row ?? null
}

const nameOf = async (userId: string | null): Promise<string | null> =>
  userId ? ((await get<{ name: string }>('SELECT name FROM users WHERE id = ?', userId))?.name ?? null) : null

const stageName = async (stageId: string | null): Promise<string | null> =>
  stageId ? ((await get<{ name: string }>('SELECT name FROM workstream_stages WHERE id = ?', stageId))?.name ?? null) : null

/** Whether this person may lead a Workstream: an active Admin, Manager or Member. */
async function canLead(userId: string): Promise<boolean> {
  const u = await get<{ level: string; active: number }>('SELECT level, active FROM users WHERE id = ?', userId)
  return !!u && u.active === 1 && u.level !== 'client'
}

/**
 * A Workstream's lead joins the Project's members, with addMember's record and notice; someone already on it gets
 * neither. Called inside the caller's tx() after canLead() and a visible Project were checked, so addMember cannot
 * refuse; if it ever did, throwing rolls the whole change back rather than leaving a lead who cannot open the Project.
 */
async function leadJoins(actor: User, projectId: string, leadId: string): Promise<void> {
  const added = await addMember(actor, projectId, leadId)
  if (!added.ok) throw new Error(`The lead could not join the Project: ${added.error}`)
}

const label = (w: { category: Category }) => CATEGORIES_LABEL[w.category]
const wsSubject = (id: string) => ({ type: 'workstream', id }) as const
const base = (w: { id: string }, p: Project) => ({ subject: wsSubject(w.id), projectId: p.id, clientId: p.client_id })

const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s))
const OptDay = z.preprocess((v) => (v === '' ? null : v), Day.nullable().optional())
const nameOk = (s: unknown): s is string => typeof s === 'string' && s.trim().length >= 1 && s.trim().length <= 120

/** Fills the due date of each open, undated task of a Stage that carries a `stage:N` rule, counted from `on`. */
async function dateStageTasks(workstreamId: string, stageId: string, on: string, cycleId: string | null): Promise<void> {
  const tasks = await all<{ id: string; due_rule: string }>(
    `SELECT id, due_rule FROM tasks
      WHERE workstream_id = ? AND stage_id = ? AND archived_at IS NULL AND state <> 'done' AND due_on IS NULL
        AND due_rule LIKE 'stage:%' ${cycleId ? 'AND cycle_id = ?' : ''}`,
    ...(cycleId ? [workstreamId, stageId, cycleId] : [workstreamId, stageId]),
  )
  for (const t of tasks) {
    const due = dueFromRule(t.due_rule, { stageStart: on })
    if (due) await run('UPDATE tasks SET due_on = ? WHERE id = ?', due, t.id)
  }
}

// ---- making a Workstream --------------------------------------------------------------------------------------

const AddInput = z.object({
  category: z.enum(CATEGORIES),
  kind: z.enum(WORKSTREAM_KINDS).optional(),
  startOn: OptDay,
  dueOn: OptDay,
  leadId: z.string().min(1).nullable().optional(),
})
export type AddWorkstreamInput = z.input<typeof AddInput>

/**
 * Adds the Workstream of one Category to a Project and copies its Template. Fixed-scope: the first Stage is current
 * and starts on `startOn` (else the later of the Project's start and `on`; Won passes the Project's start itself). Retainer: running, with its first Cycle for the month
 * of the start, at the first Stage; no copied date falls before the start. An empty Template gives one Stage,
 * Onboarding. Safe to call inside the caller's tx().
 */
export async function addWorkstream(actor: User, projectId: string, input: AddWorkstreamInput, on = today()): Promise<Result<{ id: string }>> {
  const found = await editable(actor, projectFor(projectId, actor))
  if (!found.ok) return found
  const project = found.data.row
  const parsed = AddInput.safeParse(input)
  if (!parsed.success) {
    const key = String(parsed.error.issues[0].path[0] ?? '')
    if (key === 'startOn' || key === 'dueOn') return fail(BAD_DATE)
    if (key === 'kind') return fail('Choose Fixed-scope or Retainer.')
    if (key === 'category') return fail('Choose a category from the list.')
    return fail('Check the workstream details.')
  }
  const v = parsed.data
  if (v.leadId && !(await canLead(v.leadId))) return fail('Choose an active Admin, Manager or Member as the lead.')
  const t = await get<{ default_kind: WorkstreamKind }>('SELECT default_kind FROM templates WHERE category = ?', v.category)
  const kind: WorkstreamKind = v.kind ?? t?.default_kind ?? 'fixed'
  if (kind === 'retainer' && v.dueOn) return fail(NO_END)
  // Without a start date it starts the day it is added, or with the Project when the Project has not started yet.
  const startOn = v.startOn ?? (project.start_on && project.start_on > on ? project.start_on : on)
  const cat = CATEGORIES_LABEL[v.category]

  const made = await tx(async (): Promise<Result<{ id: string }>> => {
    const id = newId()
    const sort = await get<{ n: number }>('SELECT COALESCE(max(sort) + 1, 0)::int AS n FROM workstreams WHERE project_id = ?', projectId)
    // One per Category, archived ones included (restore that one instead). One statement, so two callers cannot both win.
    const { changes } = await run(
      `INSERT INTO workstreams (id, project_id, category, kind, lead_id, start_on, due_on, retainer_status, sort, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (project_id, category) DO NOTHING`,
      id, projectId, v.category, kind, v.leadId ?? null, startOn, v.dueOn ?? null, kind === 'retainer' ? 'running' : null,
      sort?.n ?? 0, now(),
    )
    if (changes === 0) {
      const there = await get<{ archived_at: string | null }>('SELECT archived_at FROM workstreams WHERE project_id = ? AND category = ?', projectId, v.category)
      return fail(
        there?.archived_at
          ? `This project has an archived ${cat} workstream. Restore it instead.`
          : `This project already has a ${cat} workstream.`,
      )
    }
    if (v.leadId) await leadJoins(actor, projectId, v.leadId)

    let cycle: { id: string; month: string; first: boolean } | undefined
    if (kind === 'retainer') {
      const month = monthOf(startOn)
      const { startsOn, endsOn } = cycleBounds(month)
      cycle = { id: newId(), month, first: true }
      await run(
        'INSERT INTO cycles (id, workstream_id, month, starts_on, ends_on, stage_id, made_by, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)',
        cycle.id, id, month, startsOn, endsOn, actor.id, now(),
      )
    }
    const { stageIds } = await copyTemplateInto({ workstreamId: id, projectId, category: v.category, createdBy: actor.id, startOn, cycle })
    let first = stageIds[0] ?? null
    if (!first) {
      first = newId()
      await run(
        'INSERT INTO workstream_stages (id, workstream_id, name, sort, started_on, created_at) VALUES (?, ?, ?, 0, ?, ?)',
        first, id, 'Onboarding', cycle ? null : startOn, now(),
      )
    }
    if (cycle) await run('UPDATE cycles SET stage_id = ? WHERE id = ?', first, cycle.id)
    else await run('UPDATE workstreams SET stage_id = ? WHERE id = ?', first, id)
    return ok({ id })
  })
  if (!made.ok) return made
  await record(actor, {
    kind: 'status',
    what: 'Added a workstream',
    subject: wsSubject(made.data.id),
    from: null,
    to: CATEGORIES_LABEL[v.category],
    projectId,
    clientId: project.client_id,
  })
  return made
}

// ---- Stages ---------------------------------------------------------------------------------------------------

/** Writes the order of `ids` into their sort. */
async function renumber(ids: string[]): Promise<void> {
  for (const [i, id] of ids.entries()) await run('UPDATE workstream_stages SET sort = ? WHERE id = ?', i, id)
}

/** Adds a Stage at `atIndex` in the Workstream's list (skipped Stages count), or at the end. */
export async function addStage(actor: User, workstreamId: string, name: string, atIndex?: number): Promise<Result<{ id: string }>> {
  const found = await editable(actor, workstreamFor(workstreamId, actor))
  if (!found.ok) return found
  if (!nameOk(name)) return fail(BAD_NAME)
  if (atIndex !== undefined && !Number.isInteger(atIndex)) return fail('Choose a place in the list.')
  const id = newId()
  await tx(async () => {
    const ids = (await stagesOf(workstreamId)).map((s) => s.id)
    await run('INSERT INTO workstream_stages (id, workstream_id, name, sort, created_at) VALUES (?, ?, ?, ?, ?)', id, workstreamId, name.trim(), ids.length, now())
    ids.splice(atIndex === undefined ? ids.length : Math.max(0, Math.min(atIndex, ids.length)), 0, id)
    await renumber(ids)
  })
  await audit(actor, 'Added a Stage', `${label(found.data.row)}: ${name.trim()}`, found.data.project.id)
  return ok({ id })
}

export async function renameStage(actor: User, stageId: string, name: string): Promise<Result> {
  const found = await editable(actor, stageFor(stageId, actor))
  if (!found.ok) return found
  if (!nameOk(name)) return fail(BAD_NAME)
  const was = found.data.stage.name
  if (was === name.trim()) return ok(null)
  await tx(async () => {
    await run('UPDATE workstream_stages SET name = ? WHERE id = ?', name.trim(), stageId)
  })
  await audit(actor, 'Renamed a Stage', `${label(found.data.row)}: ${was} → ${name.trim()}`, found.data.project.id)
  return ok(null)
}

export async function moveStageOrder(actor: User, stageId: string, toIndex: number): Promise<Result> {
  const found = await editable(actor, stageFor(stageId, actor))
  if (!found.ok) return found
  if (!Number.isInteger(toIndex)) return fail('Choose a place in the list.')
  await tx(async () => {
    const ids = (await stagesOf(found.data.stage.workstream_id)).map((s) => s.id)
    ids.splice(ids.indexOf(stageId), 1)
    ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, stageId)
    await renumber(ids)
  })
  await audit(actor, 'Reordered Stages', `${label(found.data.row)}: ${found.data.stage.name}`, found.data.project.id)
  return ok(null)
}

/** Skips a Stage, or brings it back. The last live Stage and a current Stage (the Workstream's or any Cycle's) stay. */
export async function skipStage(actor: User, stageId: string, skipped: boolean): Promise<Result> {
  const found = await editable(actor, stageFor(stageId, actor))
  if (!found.ok) return found
  const { stage, row: w } = found.data
  if (!!stage.skipped === skipped) return ok(null)
  const refused = await tx(async (): Promise<string | null> => {
    if (skipped) {
      const live = await get<{ n: number }>(
        'SELECT count(*)::int AS n FROM workstream_stages WHERE workstream_id = ? AND skipped = 0 AND id <> ?',
        w.id,
        stageId,
      )
      if ((live?.n ?? 0) === 0) return 'A workstream needs at least one stage.'
      const current = await get(
        `SELECT 1 AS one FROM workstreams WHERE id = ? AND stage_id = ?
         UNION ALL SELECT 1 AS one FROM cycles WHERE workstream_id = ? AND stage_id = ? LIMIT 1`,
        w.id, stageId, w.id, stageId,
      )
      if (current) return 'Move the workstream to another stage first.'
    }
    await run('UPDATE workstream_stages SET skipped = ? WHERE id = ?', skipped ? 1 : 0, stageId)
    return null
  })
  if (refused) return fail(refused)
  await audit(actor, skipped ? 'Skipped a Stage' : 'Brought back a Stage', `${label(w)}: ${stage.name}`, found.data.project.id)
  return ok(null)
}

/** Moves a Fixed-scope Workstream to one of its live Stages, forward or back ("Move to next stage" and "Make current"
 * both name the Stage). The Stage left is finished on `on`; the Stage entered starts on `on` (if it never started) and
 * dates its open, undated `stage:N` tasks from `on`. Already there: nothing changes and nothing is recorded. */
export async function setStage(actor: User, workstreamId: string, stageId: string, on = today()): Promise<Result> {
  const found = await editable(actor, workstreamFor(workstreamId, actor))
  if (!found.ok) return found
  return moveTo(actor, found.data, stageId, on)
}

async function moveTo(actor: User, found: Found<Workstream>, stageId: string, on: string): Promise<Result> {
  const w = found.row
  if (w.kind === 'retainer') return fail('A retainer moves stage by stage within each cycle.')
  if (w.done_on) return fail(REOPEN_FIRST)
  const stage = await get<WorkstreamStage>('SELECT * FROM workstream_stages WHERE id = ? AND workstream_id = ?', stageId, w.id)
  if (!stage) return fail(NOT_FOUND)
  if (stage.skipped) return fail('That stage is skipped.')
  if (w.stage_id === stageId) return ok(null)
  // Read again under a lock: of two moves at once, the second finds the Workstream already there and changes nothing.
  const moved = await tx(async (): Promise<{ from: string | null } | string | null> => {
    const now = await get<{ stage_id: string | null; done_on: string | null }>('SELECT stage_id, done_on FROM workstreams WHERE id = ? FOR UPDATE', w.id)
    if (!now) return NOT_FOUND
    if (now.done_on) return REOPEN_FIRST
    if (now.stage_id === stageId) return null
    if (now.stage_id) await run('UPDATE workstream_stages SET finished_on = ? WHERE id = ?', on, now.stage_id)
    await run('UPDATE workstream_stages SET started_on = COALESCE(started_on, ?), finished_on = NULL WHERE id = ?', on, stageId)
    await run('UPDATE workstreams SET stage_id = ? WHERE id = ?', stageId, w.id)
    await dateStageTasks(w.id, stageId, on, null)
    return { from: now.stage_id }
  })
  if (typeof moved === 'string') return fail(moved)
  if (!moved) return ok(null)
  await record(actor, { ...base(w, found.project), kind: 'stage', what: 'Moved the Stage', from: await stageName(moved.from), to: stage.name, detail: label(w) })
  return ok(null)
}

/** Moves a Retainer's Cycle to one of the Workstream's live Stages. */
export async function setCycleStage(actor: User, cycleId: string, stageId: string, on = today()): Promise<Result> {
  const found = await editable(actor, cycleFor(cycleId, actor))
  if (!found.ok) return found
  return moveCycle(actor, found.data, stageId, on)
}

async function moveCycle(actor: User, found: Found<Cycle>, stageId: string, on: string): Promise<Result> {
  const c = found.row
  const stage = await get<WorkstreamStage>('SELECT * FROM workstream_stages WHERE id = ? AND workstream_id = ?', stageId, c.workstream_id)
  if (!stage) return fail(NOT_FOUND)
  if (stage.skipped) return fail('That stage is skipped.')
  if (c.stage_id === stageId) return ok(null)
  // As moveTo: the Cycle is read again under a lock, so the same move twice writes once.
  const moved = await tx(async (): Promise<{ from: string | null } | null> => {
    const now = await get<{ stage_id: string | null }>('SELECT stage_id FROM cycles WHERE id = ? FOR UPDATE', c.id)
    if (!now || now.stage_id === stageId) return null
    await run('UPDATE cycles SET stage_id = ? WHERE id = ?', stageId, c.id)
    await dateStageTasks(c.workstream_id, stageId, on, c.id)
    return { from: now.stage_id }
  })
  if (!moved) return ok(null)
  await record(actor, {
    kind: 'stage',
    what: 'Moved the Stage',
    subject: { type: 'cycle', id: c.id },
    from: await stageName(moved.from),
    to: stage.name,
    detail: c.month,
    projectId: found.project.id,
    clientId: found.project.client_id,
  })
  return ok(null)
}

/** "Move to next stage": the next live Stage, or finished from the last one. A Retainer moves its current Cycle and
 * stops at the last Stage. */
export async function advanceStage(actor: User, workstreamId: string, on = today()): Promise<Result> {
  const found = await editable(actor, workstreamFor(workstreamId, actor))
  if (!found.ok) return found
  const w = found.data.row
  const stages = await stagesOf(w.id)
  if (w.kind === 'retainer') {
    const cycle = await currentCycle(w.id, on)
    if (!cycle) return fail('This retainer has no cycle yet.')
    const next = nextLive(stages, cycle.stage_id)
    if (!next) return fail('This cycle is at its last stage.')
    return moveCycle(actor, { row: cycle, project: found.data.project }, next.id, on)
  }
  if (w.done_on) return fail(REOPEN_FIRST)
  const next = nextLive(stages, w.stage_id)
  if (!next) return finish(actor, found.data, on)
  return moveTo(actor, found.data, next.id, on)
}

/** Marks a Fixed-scope Workstream done on `on`; its current Stage finishes too. */
export async function finishWorkstream(actor: User, id: string, on = today()): Promise<Result> {
  const found = await editable(actor, workstreamFor(id, actor))
  if (!found.ok) return found
  return finish(actor, found.data, on)
}

async function finish(actor: User, found: Found<Workstream>, on: string): Promise<Result> {
  const w = found.row
  if (w.kind === 'retainer') return fail(RETAINER_FINISH)
  if (w.done_on) return ok(null)
  await tx(async () => {
    await run('UPDATE workstreams SET done_on = ? WHERE id = ?', on, w.id)
    if (w.stage_id) await run('UPDATE workstream_stages SET finished_on = COALESCE(finished_on, ?) WHERE id = ?', on, w.stage_id)
  })
  await record(actor, { ...base(w, found.project), kind: 'status', what: 'Finished the workstream', from: 'Open', to: 'Finished', detail: label(w) })
  return ok(null)
}

/** Takes a finished Workstream back to its current Stage. */
export async function reopenWorkstream(actor: User, id: string): Promise<Result> {
  const found = await editable(actor, workstreamFor(id, actor))
  if (!found.ok) return found
  const w = found.data.row
  if (w.kind === 'retainer') return fail(RETAINER_FINISH)
  if (!w.done_on) return ok(null)
  await tx(async () => {
    await run('UPDATE workstreams SET done_on = NULL WHERE id = ?', w.id)
    if (w.stage_id) await run('UPDATE workstream_stages SET finished_on = NULL WHERE id = ?', w.stage_id)
  })
  await record(actor, { ...base(w, found.data.project), kind: 'status', what: 'Reopened the workstream', from: 'Finished', to: 'Open', detail: label(w) })
  return ok(null)
}

// ---- Blocked --------------------------------------------------------------------------------------------------

/** Marks the Workstream Blocked with what it is waiting for, and tells the Project's owner and the Admins. */
export async function blockWorkstream(actor: User, id: string, reason: string): Promise<Result> {
  const found = await editable(actor, workstreamFor(id, actor))
  if (!found.ok) return found
  const text = typeof reason === 'string' ? reason.trim() : ''
  if (text.length < 3 || text.length > 500) return fail('Say what it is waiting for.')
  const w = found.data.row
  await tx(async () => {
    await run(
      'UPDATE workstreams SET blocked_at = COALESCE(blocked_at, ?), blocked_reason = ?, blocked_by = ? WHERE id = ?',
      now(), text, actor.id, w.id,
    )
  })
  await record(actor, { ...base(w, found.data.project), kind: 'status', what: 'Blocked the workstream', from: w.blocked_at ? 'blocked' : 'clear', to: 'blocked', detail: text })
  if (!w.blocked_at) await workstreamBlocked(w.id, actor.id)
  return ok(null)
}

export async function unblockWorkstream(actor: User, id: string): Promise<Result> {
  const found = await editable(actor, workstreamFor(id, actor))
  if (!found.ok) return found
  const w = found.data.row
  if (!w.blocked_at) return ok(null)
  await tx(async () => {
    await run('UPDATE workstreams SET blocked_at = NULL, blocked_reason = NULL, blocked_by = NULL WHERE id = ?', w.id)
  })
  await record(actor, { ...base(w, found.data.project), kind: 'status', what: 'Unblocked the workstream', from: 'blocked', to: 'clear', detail: w.blocked_reason })
  return ok(null)
}

// ---- Milestones -----------------------------------------------------------------------------------------------

const MilestoneFields = z.object({
  name: z.string().trim().min(1, BAD_NAME).max(120, BAD_NAME),
  dueOn: OptDay,
  note: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(500).nullable().optional()),
  stageId: z.string().min(1).nullable().optional(),
  /** Copied into the next Cycle (a Retainer's). */
  recurring: z.boolean().optional(),
})
export type MilestoneInput = z.input<typeof MilestoneFields>

const AddMilestoneFields = MilestoneFields.extend({ cycleId: z.preprocess((v) => (v === '' ? null : v), z.string().min(1).nullable().optional()) })
export type AddMilestoneInput = z.input<typeof AddMilestoneFields>

function milestoneError(e: z.ZodError): string {
  const bad = e.issues[0]
  if (bad.path[0] === 'dueOn') return BAD_DATE
  if (bad.path[0] === 'note') return 'Keep the note under 500 characters.'
  return bad.message === BAD_NAME ? BAD_NAME : 'Check the milestone details.'
}

const stageOfWorkstream = async (stageId: string | null | undefined, workstreamId: string): Promise<boolean> =>
  stageId == null || !!(await get('SELECT 1 AS one FROM workstream_stages WHERE id = ? AND workstream_id = ?', stageId, workstreamId))

/**
 * Adds a Milestone. `cycleId` must be a Cycle of this Workstream; on a Retainer without one it goes where createTask
 * puts a new task: the Cycle for the month of `on`, else none.
 */
export async function addMilestone(actor: User, workstreamId: string, input: AddMilestoneInput, on = today()): Promise<Result<{ id: string }>> {
  const found = await editable(actor, workstreamFor(workstreamId, actor))
  if (!found.ok) return found
  const parsed = AddMilestoneFields.safeParse(input)
  if (!parsed.success) return fail(milestoneError(parsed.error))
  const v = parsed.data
  if (!(await stageOfWorkstream(v.stageId, workstreamId))) return fail(NOT_FOUND)
  let cycleId = v.cycleId ?? null
  if (cycleId && !(await get('SELECT 1 AS one FROM cycles WHERE id = ? AND workstream_id = ?', cycleId, workstreamId))) return fail(NOT_FOUND)
  if (!cycleId && found.data.row.kind === 'retainer') {
    cycleId = (await get<{ id: string }>('SELECT id FROM cycles WHERE workstream_id = ? AND month = ?', workstreamId, monthOf(on)))?.id ?? null
  }
  const id = newId()
  await tx(async () => {
    const sort = await get<{ n: number }>('SELECT COALESCE(max(sort) + 1, 0)::int AS n FROM milestones WHERE workstream_id = ?', workstreamId)
    await run(
      `INSERT INTO milestones (id, workstream_id, cycle_id, stage_id, name, due_on, note, recurring, sort, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, workstreamId, cycleId, v.stageId ?? null, v.name, v.dueOn ?? null, v.note ?? null, v.recurring ? 1 : 0, sort?.n ?? 0, actor.id, now(),
    )
  })
  if (v.dueOn) {
    await record(actor, {
      kind: 'dates', what: 'Set a milestone date', subject: { type: 'milestone', id }, from: null, to: v.dueOn, detail: v.name,
      projectId: found.data.project.id, clientId: found.data.project.client_id,
    })
  }
  return ok({ id })
}

/** Changes a Milestone's name, date, note, Stage or whether it repeats; a changed date is recorded. */
export async function updateMilestone(actor: User, id: string, patch: Partial<MilestoneInput>): Promise<Result> {
  const found = await editable(actor, milestoneFor(id, actor))
  if (!found.ok) return found
  const m = found.data.row
  if (m.archived_at) return fail(NOT_FOUND)
  const parsed = MilestoneFields.partial().strict().safeParse(patch)
  if (!parsed.success) return fail(milestoneError(parsed.error))
  const v = parsed.data
  if (!(await stageOfWorkstream(v.stageId, m.workstream_id))) return fail(NOT_FOUND)
  const next = {
    name: v.name ?? m.name,
    due_on: v.dueOn !== undefined ? (v.dueOn ?? null) : m.due_on,
    note: v.note !== undefined ? (v.note ?? null) : m.note,
    stage_id: v.stageId !== undefined ? (v.stageId ?? null) : m.stage_id,
    recurring: v.recurring !== undefined ? (v.recurring ? 1 : 0) : m.recurring,
  }
  await tx(async () => {
    await run(
      'UPDATE milestones SET name = ?, due_on = ?, note = ?, stage_id = ?, recurring = ? WHERE id = ?',
      next.name, next.due_on, next.note, next.stage_id, next.recurring, id,
    )
  })
  if (next.due_on !== m.due_on) {
    await record(actor, {
      kind: 'dates', what: 'Changed a milestone date', subject: { type: 'milestone', id }, from: m.due_on, to: next.due_on, detail: next.name,
      projectId: found.data.project.id, clientId: found.data.project.client_id,
    })
  }
  return ok(null)
}

export async function setMilestoneDone(actor: User, id: string, done: boolean, on = today()): Promise<Result> {
  const found = await editable(actor, milestoneFor(id, actor))
  if (!found.ok) return found
  const m = found.data.row
  if (m.archived_at) return fail(NOT_FOUND)
  if (!!m.done_on === done) return ok(null)
  await tx(async () => {
    await run('UPDATE milestones SET done_on = ? WHERE id = ?', done ? on : null, id)
  })
  await record(actor, {
    kind: 'status', what: done ? 'Marked a milestone done' : 'Reopened a milestone', subject: { type: 'milestone', id },
    from: done ? 'Open' : 'Done', to: done ? 'Done' : 'Open', detail: m.name, projectId: found.data.project.id, clientId: found.data.project.client_id,
  })
  return ok(null)
}

export async function archiveMilestone(actor: User, id: string): Promise<Result> {
  const found = await editable(actor, milestoneFor(id, actor))
  if (!found.ok) return found
  const m = found.data.row
  if (m.archived_at) return ok(null)
  await tx(async () => {
    await run('UPDATE milestones SET archived_at = ? WHERE id = ?', now(), id)
  })
  await audit(actor, 'Removed a milestone', m.name, found.data.project.id)
  return ok(null)
}

// ---- the Workstream itself ------------------------------------------------------------------------------------

const UpdateInput = z
  .object({ startOn: OptDay, dueOn: OptDay, leadId: z.string().min(1).nullable().optional() })
  .strict()
export type WorkstreamFields = z.input<typeof UpdateInput>

/** Changes the start, the due date or the lead; each change is recorded. A Retainer has no due date. */
export async function updateWorkstream(actor: User, id: string, fields: WorkstreamFields): Promise<Result> {
  const found = await editable(actor, workstreamFor(id, actor))
  if (!found.ok) return found
  const parsed = UpdateInput.safeParse(fields)
  if (!parsed.success) {
    const key = String(parsed.error.issues[0].path[0] ?? '')
    return fail(key === 'startOn' || key === 'dueOn' ? BAD_DATE : 'Check the workstream details.')
  }
  const v = parsed.data
  const w = found.data.row
  if (w.kind === 'retainer' && v.dueOn) return fail(NO_END)
  if (v.leadId && !(await canLead(v.leadId))) return fail('Choose an active Admin, Manager or Member as the lead.')
  const next = {
    start_on: v.startOn !== undefined ? (v.startOn ?? null) : w.start_on,
    due_on: v.dueOn !== undefined ? (v.dueOn ?? null) : w.due_on,
    lead_id: v.leadId !== undefined ? (v.leadId ?? null) : w.lead_id,
  }
  await tx(async () => {
    await run('UPDATE workstreams SET start_on = ?, due_on = ?, lead_id = ? WHERE id = ?', next.start_on, next.due_on, next.lead_id, id)
    if (next.lead_id && next.lead_id !== w.lead_id) await leadJoins(actor, w.project_id, next.lead_id)
  })
  const b = { ...base(w, found.data.project), detail: label(w) }
  if (next.start_on !== w.start_on) await record(actor, { ...b, kind: 'dates', what: 'Changed the start date', from: w.start_on, to: next.start_on })
  if (next.due_on !== w.due_on) await record(actor, { ...b, kind: 'dates', what: 'Changed the due date', from: w.due_on, to: next.due_on })
  if (next.lead_id !== w.lead_id) {
    await record(actor, { ...b, kind: 'assignment', what: 'Changed the lead', from: await nameOf(w.lead_id), to: await nameOf(next.lead_id) })
  }
  return ok(null)
}

async function setArchived(actor: User, id: string, archive: boolean): Promise<Result> {
  const found = await editable(actor, workstreamFor(id, actor))
  if (!found.ok) return found
  const w = found.data.row
  if ((w.archived_at !== null) === archive) return ok(null)
  await tx(async () => {
    await run('UPDATE workstreams SET archived_at = ? WHERE id = ?', archive ? now() : null, id)
  })
  await record(actor, {
    ...base(w, found.data.project),
    kind: 'status',
    what: archive ? 'Archived the workstream' : 'Restored the workstream',
    from: archive ? 'Shown' : 'Archived',
    to: archive ? 'Archived' : 'Shown',
    detail: label(w),
  })
  return ok(null)
}

export const archiveWorkstream = (actor: User, id: string): Promise<Result> => setArchived(actor, id, true)
export const restoreWorkstream = (actor: User, id: string): Promise<Result> => setArchived(actor, id, false)

// ---- read -----------------------------------------------------------------------------------------------------

export type WorkstreamDetail = {
  workstream: Workstream
  /** Every Stage, skipped ones too, in order. */
  stages: WorkstreamStage[]
  /** Fixed-scope: the Workstream's. Retainer: its current Cycle's (lib/cycle-rule.ts: the Cycle for the month of `on`,
   * else the latest). */
  currentStageId: string | null
  cycles: { id: string; month: string; stage_id: string | null }[]
  /** The unarchived Milestones, in order. */
  milestones: Milestone[]
  progress: number | null
  delayed: boolean
  /** Why it reads late and since when: its unarchived Milestones, its own date and all its unarchived Deliverables,
   * whichever Cycle (lateness is never hidden). Null when nothing is late. */
  late: Late | null
  /** Who marked it Blocked; null when not Blocked. */
  blocked_by_name: string | null
}

/** One Workstream with its Stages, Cycles and Milestones; null when missing or hidden from `viewer`. */
export async function workstreamDetail(viewer: User, id: string, on = today()): Promise<WorkstreamDetail | null> {
  const found = await workstreamFor(id, viewer)
  if (!found) return null
  const workstream = found.row
  const [stages, cycles, milestones] = await Promise.all([
    stagesOf(id),
    all<{ id: string; month: string; stage_id: string | null }>('SELECT id, month, stage_id FROM cycles WHERE workstream_id = ? ORDER BY month', id),
    all<Milestone>('SELECT * FROM milestones WHERE workstream_id = ? AND archived_at IS NULL ORDER BY sort, created_at, id', id),
  ])
  let currentStageId = workstream.stage_id
  if (workstream.kind === 'retainer') {
    currentStageId = currentCycleOf(cycles, on)?.stage_id ?? null
  }
  // Lateness looks at every unarchived Deliverable, whichever Cycle.
  const deliverables = await all<{ name: string; state: DeliverableState; due_on: string | null; archived_at: string | null }>(
    'SELECT name, state, due_on, archived_at FROM deliverables WHERE workstream_id = ? AND archived_at IS NULL',
    id,
  )
  return {
    workstream,
    stages,
    currentStageId,
    cycles,
    milestones,
    progress: workstreamProgress({ kind: workstream.kind, done_on: workstream.done_on, stage_id: currentStageId }, stages),
    delayed: workstreamDelayed(workstream, milestones, on),
    late: workstreamLate(workstream, milestones, deliverables, on),
    blocked_by_name: workstream.blocked_at ? await nameOf(workstream.blocked_by) : null,
  }
}
