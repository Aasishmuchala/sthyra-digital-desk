// Deliverables: what is handed to a Client, its state, and its Revision rounds (docs/adr/0003: review belongs to the
// Deliverable). The state is set by hand in Phase 1. Each time a Client's feedback comes back (With client → Changes
// requested) one Revision round is used; past the rounds agreed, the next is Out of scope. Nothing else moves the count.
//   const made = await addDeliverable(actor, workstreamId, { name: 'Logo options' })       Result<{ id }>
//   const moved = await setDeliverableState(actor, id, 'with_client', 'Sent to the client')  Result<{ outOfScope }>
//   const page = await deliverableDetail(viewer, id)                                         null when missing or hidden
// A hidden or missing Deliverable answers "not found" before any permission answer, so a guess learns nothing. Each
// operation writes inside tx(), which nests, so a caller may wrap several in its own.
import { z } from 'zod'
import { all, get, newId, now, run, tx } from './db'
import { can, deliverableFor, projectScope, workstreamFor, worksOnDeliverable } from './access'
import { audit, record } from './audit'
import { deliverableDelayed } from './delayed'
import { DELIVERABLE_STATES, DELIVERABLE_STATES_LABEL, type DeliverableState } from './domain'
import { today } from './format'
import { listLinks } from './links'
import { deliverableForReview } from './notify/events'
import type { TaskState } from './domain'
import type { Deliverable, DeliverableEvent, Link, Result, User } from './types'

const NOT_ALLOWED = 'You cannot do that.'
const NOT_FOUND = 'That was not found.'
const BAD_DATE = 'Write the date as day, month and year.'
const BAD_NAME = 'Give it a name of 1 to 120 characters.'
const BAD_ROUNDS = 'Rounds must be a whole number from 0 to 20.'
const BAD_OWNER = 'Choose an active Admin, Manager or Member as the owner.'
const ONLY_FROM_CLIENT = 'A deliverable can only go to Changes requested from With client.'

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const ok = <T>(data: T): { ok: true; data: T } => ({ ok: true, data })

const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s))
const OptDay = z.preprocess((v) => (v === '' ? null : v), Day.nullable().optional())
const OptText = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(5000).nullable().optional())
const OptId = z.preprocess((v) => (v === '' ? null : v), z.string().min(1).nullable().optional())
const Name = z.string().trim().min(1).max(120)
const Rounds = z.number().int().min(0).max(20)

const subject = (id: string) => ({ type: 'deliverable', id }) as const
const label = (s: DeliverableState | null) => (s ? DELIVERABLE_STATES_LABEL[s] : null)

// ---- reads ----------------------------------------------------------------------------------------------------

export type DeliverableRow = Deliverable & {
  project_id: string
  project_code: string
  owner_name: string | null
  stage_name: string | null
  /** The Project's Manager: who looks at it in Internal review. */
  review_for: string | null
  /** One more Revision round than were agreed. */
  out_of_scope: boolean
  delayed: boolean
  /** Whether `viewer` may move it to at least one other state: `allowed_states.length > 0`. */
  can_set_state: boolean
  /** The states `viewer` may move it to from where it is: exactly what setDeliverableState accepts from them. */
  allowed_states: DeliverableState[]
  /** Its unarchived, dated task that is not Done and is due first (then by title); null when none. */
  next_task: { id: string; title: string; due_on: string } | null
}

export type DeliverableFilters = {
  projectId?: string
  workstreamId?: string
  cycleId?: string
  state?: DeliverableState
  /** Archived ones are hidden unless asked. */
  archived?: boolean
}

type Raw = Deliverable & {
  project_id: string
  project_code: string
  owner_name: string | null
  stage_name: string | null
  review_for: string | null
  works_on: number
}

/**
 * The one rule for moving a Deliverable: the states `actor` may move it to from `from`, the current state left out.
 * `worksOn` is worksOnDeliverable(). setDeliverableState refuses every other state, and the reads list these.
 */
export function allowedStates(actor: User, from: DeliverableState, worksOn: boolean): DeliverableState[] {
  return DELIVERABLE_STATES.filter((to) => to !== from && can(actor, 'deliverable.state', { worksOn, from, to }))
}

type NextTask = { deliverable_id: string; id: string; title: string; due_on: string }

/** Each Deliverable's next task, in one query. */
async function nextTasks(ids: string[]): Promise<Map<string, DeliverableRow['next_task']>> {
  if (ids.length === 0) return new Map()
  const rows = await all<NextTask>(
    `SELECT DISTINCT ON (t.deliverable_id) t.deliverable_id, t.id, t.title, t.due_on
       FROM tasks t
      WHERE t.deliverable_id = ANY(string_to_array(?, ',')) AND t.archived_at IS NULL AND t.state <> 'done' AND t.due_on IS NOT NULL
      ORDER BY t.deliverable_id, t.due_on, t.title, t.id`,
    ids.join(','),
  )
  return new Map(rows.map(({ deliverable_id, ...t }) => [deliverable_id, t]))
}

async function select(viewer: User, where: string[], params: string[], archived: boolean, on: string): Promise<DeliverableRow[]> {
  const scope = projectScope(viewer)
  const found = await all<Raw>(
    `SELECT d.*, p.id AS project_id, p.code AS project_code, o.name AS owner_name, s.name AS stage_name, m.name AS review_for,
            (d.owner_id = ? OR EXISTS (SELECT 1 FROM tasks t WHERE t.deliverable_id = d.id AND t.assignee_id = ? AND t.archived_at IS NULL))::int AS works_on
       FROM deliverables d
       JOIN workstreams w ON w.id = d.workstream_id
       JOIN projects p ON p.id = w.project_id
       LEFT JOIN users o ON o.id = d.owner_id
       LEFT JOIN users m ON m.id = p.owner_id
       LEFT JOIN workstream_stages s ON s.id = d.stage_id
      WHERE ${[scope.sql, ...where, ...(archived ? [] : ['d.archived_at IS NULL'])].join(' AND ')}
      ORDER BY p.code, d.sort, d.created_at, d.id`,
    viewer.id,
    viewer.id,
    ...scope.params,
    ...params,
  )
  const next = await nextTasks(found.map((d) => d.id))
  return found.map(({ works_on, ...d }) => {
    const allowed = allowedStates(viewer, d.state, works_on === 1)
    return {
      ...d,
      out_of_scope: d.rounds_used > d.rounds_agreed,
      delayed: deliverableDelayed(d, on),
      can_set_state: allowed.length > 0,
      allowed_states: allowed,
      next_task: next.get(d.id) ?? null,
    }
  })
}

/** The Deliverables `viewer` may see, newest Projects' codes first by code, then in order. */
export function listDeliverables(viewer: User, filters: DeliverableFilters = {}, on = today()): Promise<DeliverableRow[]> {
  const where: string[] = []
  const params: string[] = []
  if (filters.projectId) (where.push('p.id = ?'), params.push(filters.projectId))
  if (filters.workstreamId) (where.push('d.workstream_id = ?'), params.push(filters.workstreamId))
  if (filters.cycleId) (where.push('d.cycle_id = ?'), params.push(filters.cycleId))
  if (filters.state) (where.push('d.state = ?'), params.push(filters.state))
  return select(viewer, where, params, !!filters.archived, on)
}

export type DeliverableDetail = {
  deliverable: DeliverableRow
  /** Newest first. */
  events: DeliverableEvent[]
  links: Link[]
  tasks: { id: string; title: string; state: TaskState }[]
}

/** One Deliverable with its history, its Working-file links and its tasks; null when missing or hidden. */
export async function deliverableDetail(viewer: User, id: string, on = today()): Promise<DeliverableDetail | null> {
  const [deliverable] = await select(viewer, ['d.id = ?'], [id], true, on)
  if (!deliverable) return null
  const events = await all<DeliverableEvent>('SELECT * FROM deliverable_events WHERE deliverable_id = ? ORDER BY at DESC, id DESC', id)
  const links = await listLinks(viewer, { deliverableId: id })
  const tasks = await all<{ id: string; title: string; state: TaskState }>(
    'SELECT id, title, state FROM tasks WHERE deliverable_id = ? AND archived_at IS NULL ORDER BY sort, created_at, id',
    id,
  )
  return { deliverable, events, links, tasks }
}

// ---- writing --------------------------------------------------------------------------------------------------

/** Whether this person may own a Deliverable: an active Admin, Manager or Member. */
async function canOwn(userId: string): Promise<boolean> {
  const u = await get<{ level: string; active: number }>('SELECT level, active FROM users WHERE id = ?', userId)
  return !!u && u.active === 1 && u.level !== 'client'
}

const nameOf = async (userId: string | null): Promise<string | null> =>
  userId ? ((await get<{ name: string }>('SELECT name FROM users WHERE id = ?', userId))?.name ?? null) : null

/** An owner works on the Project, so they are added to it. */
const joinProject = (projectId: string, userId: string, byId: string) =>
  run('INSERT INTO project_members (project_id, user_id, added_by, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', projectId, userId, byId, now())

/** The Stage must belong to the Workstream, the Cycle too. */
async function placeOk(workstreamId: string, stageId: string | null | undefined, cycleId: string | null | undefined): Promise<boolean> {
  if (stageId && !(await get('SELECT 1 AS one FROM workstream_stages WHERE id = ? AND workstream_id = ?', stageId, workstreamId))) return false
  if (cycleId && !(await get('SELECT 1 AS one FROM cycles WHERE id = ? AND workstream_id = ?', cycleId, workstreamId))) return false
  return true
}

const AddInput = z.object({
  name: Name,
  description: OptText,
  stageId: OptId,
  ownerId: OptId,
  dueOn: OptDay,
  roundsAgreed: Rounds.optional(),
  cycleId: OptId,
  recurring: z.boolean().optional(),
})
export type AddDeliverableInput = z.input<typeof AddInput>

function problem(error: z.ZodError): string {
  const key = String(error.issues[0].path[0] ?? '')
  if (key === 'name') return BAD_NAME
  if (key === 'dueOn') return BAD_DATE
  if (key === 'roundsAgreed' || key === 'roundsUsed') return BAD_ROUNDS
  return 'Check the deliverable details.'
}

/** Adds a Deliverable to a Workstream. Rounds agreed default to 2. An owner joins the Project. */
export async function addDeliverable(actor: User, workstreamId: string, input: AddDeliverableInput): Promise<Result<{ id: string }>> {
  const found = await workstreamFor(workstreamId, actor)
  if (!found) return fail(NOT_FOUND)
  if (!can(actor, 'deliverable.edit')) return fail(NOT_ALLOWED)
  const parsed = AddInput.safeParse(input)
  if (!parsed.success) return fail(problem(parsed.error))
  const v = parsed.data
  if (v.ownerId && !(await canOwn(v.ownerId))) return fail(BAD_OWNER)
  if (!(await placeOk(workstreamId, v.stageId, v.cycleId))) return fail(NOT_FOUND)
  const id = newId()
  await tx(async () => {
    const sort = await get<{ n: number }>('SELECT COALESCE(max(sort) + 1, 0)::int AS n FROM deliverables WHERE workstream_id = ?', workstreamId)
    await run(
      `INSERT INTO deliverables (id, workstream_id, cycle_id, stage_id, name, description, owner_id, due_on, rounds_agreed, recurring, sort, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, workstreamId, v.cycleId ?? null, v.stageId ?? null, v.name, v.description ?? null, v.ownerId ?? null, v.dueOn ?? null,
      v.roundsAgreed ?? 2, v.recurring ? 1 : 0, sort?.n ?? 0, actor.id, now(),
    )
    if (v.ownerId) await joinProject(found.project.id, v.ownerId, actor.id)
  })
  await audit(actor, 'Added a deliverable', v.name, found.project.id)
  return ok({ id })
}

const UpdateInput = z.object({
  name: Name.optional(),
  description: OptText,
  stageId: OptId,
  ownerId: OptId,
  dueOn: OptDay,
  roundsAgreed: Rounds.optional(),
  /** A hand correction of the count; the state rules are the only other thing that moves it. */
  roundsUsed: z.number().int().min(0).max(99).optional(),
  recurring: z.boolean().optional(),
})
export type UpdateDeliverableInput = z.input<typeof UpdateInput>

/** Changes the fields given (undefined leaves one alone; null clears a description, Stage, owner or date). */
export async function updateDeliverable(actor: User, id: string, fields: UpdateDeliverableInput): Promise<Result> {
  const found = await deliverableFor(id, actor)
  if (!found) return fail(NOT_FOUND)
  if (!can(actor, 'deliverable.edit')) return fail(NOT_ALLOWED)
  const parsed = UpdateInput.safeParse(fields)
  if (!parsed.success) return fail(problem(parsed.error))
  const v = parsed.data
  const d = found.row
  if (v.ownerId && !(await canOwn(v.ownerId))) return fail(BAD_OWNER)
  if (!(await placeOk(d.workstream_id, v.stageId, undefined))) return fail(NOT_FOUND)

  const sets: string[] = []
  const params: (string | number | null)[] = []
  const set = (column: string, value: string | number | null) => (sets.push(`${column} = ?`), params.push(value))
  if (v.name !== undefined) set('name', v.name)
  if (v.description !== undefined) set('description', v.description)
  if (v.stageId !== undefined) set('stage_id', v.stageId)
  if (v.ownerId !== undefined) set('owner_id', v.ownerId)
  if (v.dueOn !== undefined) set('due_on', v.dueOn)
  if (v.roundsAgreed !== undefined) set('rounds_agreed', v.roundsAgreed)
  if (v.roundsUsed !== undefined) set('rounds_used', v.roundsUsed)
  if (v.recurring !== undefined) set('recurring', v.recurring ? 1 : 0)
  if (sets.length === 0) return ok(null)

  await tx(async () => {
    await run(`UPDATE deliverables SET ${sets.join(', ')} WHERE id = ?`, ...params, id)
    if (v.ownerId) await joinProject(found.project.id, v.ownerId, actor.id)
  })
  const base = { subject: subject(id), projectId: found.project.id, clientId: found.project.client_id }
  if (v.dueOn !== undefined) await record(actor, { ...base, kind: 'dates', what: 'Changed the due date', from: d.due_on, to: v.dueOn })
  if (v.ownerId !== undefined) {
    await record(actor, { ...base, kind: 'assignment', what: 'Changed the owner', from: await nameOf(d.owner_id), to: await nameOf(v.ownerId) })
  }
  if (v.roundsAgreed !== undefined) {
    await record(actor, { ...base, kind: 'deliverable_state', what: 'Changed the rounds agreed', from: String(d.rounds_agreed), to: String(v.roundsAgreed) })
  }
  if (v.roundsUsed !== undefined) {
    await record(actor, { ...base, kind: 'deliverable_state', what: 'Corrected the rounds used', from: String(d.rounds_used), to: String(v.roundsUsed) })
  }
  const others = [v.name, v.description, v.stageId, v.recurring].some((x) => x !== undefined)
  if (others) await audit(actor, 'Edited a deliverable', d.name, found.project.id)
  return ok(null)
}

async function setArchived(actor: User, id: string, archived: boolean): Promise<Result> {
  const found = await deliverableFor(id, actor)
  if (!found) return fail(NOT_FOUND)
  if (!can(actor, 'deliverable.edit')) return fail(NOT_ALLOWED)
  if (!!found.row.archived_at === archived) return ok(null)
  await run('UPDATE deliverables SET archived_at = ? WHERE id = ?', archived ? now() : null, id)
  await audit(actor, archived ? 'Archived a deliverable' : 'Restored a deliverable', found.row.name, found.project.id)
  return ok(null)
}

export const archiveDeliverable = (actor: User, id: string): Promise<Result> => setArchived(actor, id, true)
export const restoreDeliverable = (actor: User, id: string): Promise<Result> => setArchived(actor, id, false)

/**
 * Moves a Deliverable to another state. With client → Changes requested is the one move that uses a Revision round;
 * Changes requested is reached from nowhere else. Approved and Delivered date themselves from `on`; leaving Delivered
 * clears its date. Each change leaves one history row, one audit record, and, into Internal review, a notice.
 */
export async function setDeliverableState(
  actor: User,
  id: string,
  to: DeliverableState,
  note?: string,
  on = today(),
): Promise<Result<{ outOfScope: boolean }>> {
  const found = await deliverableFor(id, actor)
  if (!found) return fail(NOT_FOUND)
  const d = found.row
  // Someone who may move it nowhere from here is told so before any other answer.
  const may = allowedStates(actor, d.state, await worksOnDeliverable(actor.id, id))
  if (may.length === 0) return fail(NOT_ALLOWED)
  if (!DELIVERABLE_STATES.includes(to)) return fail('Choose a state from the list.')
  if (to === d.state) return ok({ outOfScope: d.rounds_used > d.rounds_agreed })
  if (to === 'changes_requested' && d.state !== 'with_client') return fail(ONLY_FROM_CLIENT)
  if (!may.includes(to)) return fail(NOT_ALLOWED)
  const text = typeof note === 'string' && note.trim() ? note.trim().slice(0, 2000) : null

  const moved = await tx(async (): Promise<Result<{ outOfScope: boolean }>> => {
    const round = to === 'changes_requested' && d.state === 'with_client'
    // Guarded on the state we read, so two people moving it at once cannot both count the same round.
    const { changes } = await run(
      `UPDATE deliverables
          SET state = ?, state_changed_at = ?, rounds_used = rounds_used + ?,
              approved_on = CASE WHEN ? = 'approved' THEN ? ELSE approved_on END,
              delivered_on = CASE WHEN ? = 'delivered' THEN ? WHEN state = 'delivered' THEN NULL ELSE delivered_on END
        WHERE id = ? AND state = ?`,
      to, now(), round ? 1 : 0, to, on, to, on, id, d.state,
    )
    if (changes === 0) return fail('Someone else just changed this deliverable. Reload and try again.')
    const after = await get<{ rounds_used: number; rounds_agreed: number }>('SELECT rounds_used, rounds_agreed FROM deliverables WHERE id = ?', id)
    await run(
      'INSERT INTO deliverable_events (id, deliverable_id, at, user_id, user_name, from_state, to_state, round, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      newId(), id, now(), actor.id, actor.name, d.state, to, after?.rounds_used ?? d.rounds_used, text,
    )
    return ok({ outOfScope: !!after && after.rounds_used > after.rounds_agreed })
  })
  if (!moved.ok) return moved
  await record(actor, {
    kind: 'deliverable_state',
    what: 'Moved a deliverable',
    subject: subject(id),
    from: label(d.state),
    to: label(to),
    detail: text ?? d.name,
    projectId: found.project.id,
    clientId: found.project.client_id,
  })
  if (to === 'internal_review') await deliverableForReview(id, actor.id)
  return moved
}
