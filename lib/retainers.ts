// Retainers: pausing and ending one, and making its next Cycle (docs/decisions.md 4 and 12). A new Cycle is copied
// from the latest earlier Cycle's repeating items (recurring = 1), not from the Template, so a Manager can add or drop
// a repeating task and the next month follows.
//   await pauseRetainer(actor, workstreamId)              Result; resumeRetainer, endRetainer(actor, id, on) alike
//   await startNextCycle(actor, workstreamId, on)         Result<{ id, month }>: the Cycle the job makes next, now
//   const rows = await cyclesOf(viewer, workstreamId, on) newest first; [] when missing or hidden
//   await makeCycle(workstreamId, month, 'job')           no permission check: lib/jobs/cycles.ts and startNextCycle
// The Cycle row is the claim: INSERT … ON CONFLICT (workstream_id, month) DO NOTHING, so of two runs at once only the
// one that inserted copies anything. Notices go after the copy is committed.
import { all, get, newId, now, run, tx } from './db'
import { can, workstreamFor, type Found } from './access'
import { audit, record } from './audit'
import { CATEGORIES_LABEL, RETAINER_STATUSES_LABEL, type RetainerStatus } from './domain'
import { dueFromRule } from './duerules'
import { addDays, daysBetween, today } from './format'
import { notify } from './notify'
import type { Cycle, Result, User, Workstream } from './types'
import { cycleBounds, monthOf } from './workstreams'

const NOT_ALLOWED = 'You cannot do that.'
const NOT_FOUND = 'That was not found.'
const NOT_RETAINER = 'That is not a retainer.'
const ENDED = 'This retainer has ended.'
const PAUSED = 'Resume the retainer first.'
const WORKSTREAM_ARCHIVED = 'Restore the workstream first.'
const PROJECT_ARCHIVED = 'Restore the project first.'
const PROJECT_NOT_ACTIVE = 'Set the project to Active first.'

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const ok = <T>(data: T): { ok: true; data: T } => ({ ok: true, data })

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
]

/** '2027-03' → 'March 2027'. */
export function monthName(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
}

/** The month after 'YYYY-MM': '2027-12' → '2028-01'. */
export function nextMonth(month: string): string {
  return monthOf(addDays(cycleBounds(month).endsOn, 1))
}

/**
 * The month "Create it now" makes on day `on`, given the Retainer's latest Cycle: the month of `on` when the latest is
 * before it (the job would make that month next, and never one at or before the latest), else the month after.
 */
export function cycleToMake(latest: string | null, on: string): string {
  const current = monthOf(on)
  return latest && latest < current ? current : nextMonth(current)
}

/** How many days before a month starts the nightly job makes its Cycle (lib/jobs/cycles.ts). */
export const CYCLE_LEAD_DAYS = 5

/** The day the job makes next month's Cycle: the first day of the month after `on`, less CYCLE_LEAD_DAYS. */
export function nextCycleMadeOn(on = today()): string {
  return addDays(`${nextMonth(monthOf(on))}-01`, -CYCLE_LEAD_DAYS)
}

// ---- finding and checking -------------------------------------------------------------------------------------

/** Found and visible first ("not found" for both), then allowed, then a Retainer. */
async function retainer(actor: User, workstreamId: string): Promise<Result<Found<Workstream>>> {
  const hit = await workstreamFor(workstreamId, actor)
  if (!hit) return fail(NOT_FOUND)
  if (!can(actor, 'workstream.edit')) return fail(NOT_ALLOWED)
  if (hit.row.kind !== 'retainer') return fail(NOT_RETAINER)
  return ok(hit)
}

// ---- pause, resume, end ---------------------------------------------------------------------------------------

async function setStatus(actor: User, workstreamId: string, to: RetainerStatus, on: string): Promise<Result> {
  const found = await retainer(actor, workstreamId)
  if (!found.ok) return found
  const { row: w, project } = found.data
  // Decided on the row read again under a lock, so "End retainer" and "Resume" pressed at once cannot leave an ended
  // Retainer running: whichever comes second sees what the first wrote.
  const decided = await tx(async (): Promise<Result<RetainerStatus | null>> => {
    const now = await get<{ retainer_status: RetainerStatus | null }>('SELECT retainer_status FROM workstreams WHERE id = ? FOR UPDATE', w.id)
    const was = now?.retainer_status ?? 'running'
    if (was === 'ended' && to !== 'ended') return fail(ENDED)
    if (was === to) return ok(null)
    if (to === 'ended') await run('UPDATE workstreams SET retainer_status = ?, retainer_ended_on = ? WHERE id = ?', to, on, w.id)
    else await run('UPDATE workstreams SET retainer_status = ? WHERE id = ?', to, w.id)
    return ok(was)
  })
  if (!decided.ok) return decided
  const was = decided.data
  if (!was) return ok(null)
  const what = { running: 'Resumed the retainer', paused: 'Paused the retainer', ended: 'Ended the retainer' }[to]
  await record(actor, {
    kind: 'status',
    what,
    subject: { type: 'workstream', id: w.id },
    from: RETAINER_STATUSES_LABEL[was],
    to: RETAINER_STATUSES_LABEL[to],
    detail: to === 'ended' ? `${CATEGORIES_LABEL[w.category]}, ended ${on}` : CATEGORIES_LABEL[w.category],
    projectId: project.id,
    clientId: project.client_id,
  })
  return ok(null)
}

/** Stops new Cycles being made; the Cycles already made stay as they are. */
export const pauseRetainer = (actor: User, workstreamId: string): Promise<Result> => setStatus(actor, workstreamId, 'paused', today())
/** Lets a paused Retainer make Cycles again. An ended one cannot be resumed. */
export const resumeRetainer = (actor: User, workstreamId: string): Promise<Result> => setStatus(actor, workstreamId, 'running', today())
/** Ends the Retainer on `on`: no more Cycles, for good. */
export const endRetainer = (actor: User, workstreamId: string, on = today()): Promise<Result> => setStatus(actor, workstreamId, 'ended', on)

// ---- making a Cycle -------------------------------------------------------------------------------------------

/** What writeCycle made: the new Cycle and, to call once the copy is committed, its notices. */
export type MadeCycle = { id: string; month: string; tell: () => Promise<void> }

type OldTask = {
  id: string
  parent_id: string | null
  deliverable_id: string | null
  stage_id: string | null
  title: string
  description: string | null
  assignee_id: string | null
  priority: string
  start_on: string | null
  due_on: string | null
  due_rule: string | null
  estimate_hours: string | number | null
  recurring: number
  sort: number
  department: string | null
}

/** The same place in the new month: the offset from the old Cycle's first day (at least 0), capped at the new last day. */
function shift(date: string | null, from: Cycle, to: { startsOn: string; endsOn: string }): string | null {
  if (!date) return null
  const moved = addDays(to.startsOn, Math.max(0, daysBetween(from.starts_on, date)))
  return moved > to.endsOn ? to.endsOn : moved
}

/**
 * Makes the Cycle `month` of a Retainer and copies the latest earlier Cycle's repeating items into it. Answers null,
 * having done nothing more, when that Cycle already exists. No permission check; writes inside the caller's tx()
 * (it nests), and the caller calls `tell()` after the transaction has committed.
 */
export async function writeCycle(workstreamId: string, month: string, madeBy: string): Promise<MadeCycle | null> {
  return tx(async (): Promise<MadeCycle | null> => {
    const bounds = cycleBounds(month)
    const id = newId()
    const claimed = await get<{ id: string }>(
      `INSERT INTO cycles (id, workstream_id, month, starts_on, ends_on, stage_id, made_by, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?) ON CONFLICT (workstream_id, month) DO NOTHING RETURNING id`,
      id, workstreamId, month, bounds.startsOn, bounds.endsOn, madeBy, now(),
    )
    if (!claimed) return null

    const w = await get<{ project_id: string; category: Workstream['category']; code: string; project_name: string }>(
      `SELECT w.project_id, w.category, p.code, p.name AS project_name
         FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE w.id = ?`,
      workstreamId,
    )
    if (!w) throw new Error(`No workstream ${workstreamId}`)
    const firstStage = await get<{ id: string }>(
      'SELECT id FROM workstream_stages WHERE workstream_id = ? AND skipped = 0 ORDER BY sort, created_at, id LIMIT 1',
      workstreamId,
    )
    await run('UPDATE cycles SET stage_id = ? WHERE id = ?', firstStage?.id ?? null, id)

    const createdBy = madeBy === 'job' ? null : madeBy
    const at = now()
    const old = await get<Cycle>('SELECT * FROM cycles WHERE workstream_id = ? AND month < ? ORDER BY month DESC LIMIT 1', workstreamId, month)
    const assignees = new Set<string>()
    let copied = 0
    if (old) {
      // A task's assignee and a Deliverable's owner stay when still an active Admin, Manager or Member (a Member only
      // while on the Project); otherwise the copy has nobody, and a Manager sees it needs someone.
      const keep = new Set(
        (await all<{ id: string }>(
          `SELECT u.id FROM users u
            WHERE u.active = 1 AND (u.level IN ('admin', 'manager')
               OR (u.level = 'member' AND EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = ? AND m.user_id = u.id)))`,
          w.project_id,
        )).map((u) => u.id),
      )
      // Deliverables first, so a task can point at its Deliverable's new copy.
      const deliverables = await all<{ id: string; stage_id: string | null; name: string; description: string | null; owner_id: string | null; due_on: string | null; rounds_agreed: number; sort: number }>(
        `SELECT id, stage_id, name, description, owner_id, due_on, rounds_agreed, sort FROM deliverables
          WHERE cycle_id = ? AND archived_at IS NULL AND recurring = 1 ORDER BY sort, created_at, id`,
        old.id,
      )
      const newDeliverable = new Map<string, string>()
      for (const d of deliverables) {
        const did = newId()
        newDeliverable.set(d.id, did)
        await run(
          `INSERT INTO deliverables (id, workstream_id, cycle_id, stage_id, name, description, state, owner_id, due_on, rounds_agreed,
                                     rounds_used, recurring, sort, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'not_started', ?, ?, ?, 0, 1, ?, ?, ?)`,
          did, workstreamId, id, d.stage_id, d.name, d.description, d.owner_id && keep.has(d.owner_id) ? d.owner_id : null,
          shift(d.due_on, old, bounds), d.rounds_agreed, d.sort,
          createdBy, at,
        )
      }

      const milestones = await all<{ stage_id: string | null; name: string; due_on: string | null; note: string | null; sort: number }>(
        `SELECT stage_id, name, due_on, note, sort FROM milestones
          WHERE cycle_id = ? AND archived_at IS NULL AND recurring = 1 ORDER BY sort, created_at, id`,
        old.id,
      )
      for (const m of milestones) {
        await run(
          `INSERT INTO milestones (id, workstream_id, cycle_id, stage_id, name, due_on, note, recurring, sort, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
          newId(), workstreamId, id, m.stage_id, m.name, shift(m.due_on, old, bounds), m.note, m.sort, createdBy, at,
        )
      }

      // Repeating top-level tasks and their unarchived subtasks; parents first.
      const COLS = 't.id, t.parent_id, t.deliverable_id, t.stage_id, t.title, t.description, t.assignee_id, t.priority, t.start_on, t.due_on, t.due_rule, t.estimate_hours, t.recurring, t.sort, t.department'
      const parents = await all<OldTask>(
        `SELECT ${COLS} FROM tasks t
          WHERE t.cycle_id = ? AND t.parent_id IS NULL AND t.archived_at IS NULL AND t.recurring = 1 ORDER BY t.sort, t.created_at, t.id`,
        old.id,
      )
      const subtasks = await all<OldTask>(
        `SELECT ${COLS} FROM tasks t JOIN tasks p ON p.id = t.parent_id
          WHERE p.cycle_id = ? AND p.parent_id IS NULL AND p.archived_at IS NULL AND p.recurring = 1 AND t.archived_at IS NULL
          ORDER BY t.sort, t.created_at, t.id`,
        old.id,
      )
      const newTask = new Map<string, string>()
      for (const t of [...parents, ...subtasks]) {
        const tid = newId()
        newTask.set(t.id, tid)
        const parentId = t.parent_id ? (newTask.get(t.parent_id) ?? null) : null
        const assignee = t.assignee_id && keep.has(t.assignee_id) ? t.assignee_id : null
        let due: string | null
        if (!t.due_rule) due = shift(t.due_on, old, bounds)
        else if (t.due_rule.startsWith('stage:')) {
          // A Stage rule counts from the Stage's start: the first live Stage starts with the Cycle, the others later.
          due = t.stage_id && t.stage_id === firstStage?.id ? dueFromRule(t.due_rule, { stageStart: bounds.startsOn }) : null
        } else due = dueFromRule(t.due_rule, { cycleMonth: month })
        await run(
          `INSERT INTO tasks (id, project_id, workstream_id, cycle_id, stage_id, deliverable_id, parent_id, title, description,
                              assignee_id, state, priority, start_on, due_on, due_rule, estimate_hours, recurring, sort, department, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          tid, w.project_id, workstreamId, id, t.stage_id, t.deliverable_id ? (newDeliverable.get(t.deliverable_id) ?? null) : null,
          parentId, t.title, t.description, assignee, t.priority, shift(t.start_on, old, bounds), due, t.due_rule,
          t.estimate_hours === null ? null : String(t.estimate_hours), t.parent_id ? t.recurring : 1, t.sort, t.department, createdBy, at,
        )
        const items = await all<{ text: string; sort: number }>('SELECT text, sort FROM task_checklist WHERE task_id = ? ORDER BY sort, id', t.id)
        for (const c of items) {
          await run('INSERT INTO task_checklist (id, task_id, text, done, sort) VALUES (?, ?, ?, 0, ?)', newId(), tid, c.text, c.sort)
        }
        if (assignee) assignees.add(assignee)
        copied += 1
      }
    }

    const tell = async () => {
      if (assignees.size === 0) return
      await notify([...assignees], {
        kind: 'cycle-ready',
        title: `${monthName(month)} tasks are ready: ${w.project_name}`,
        body: `${copied} ${copied === 1 ? 'task' : 'tasks'} for ${CATEGORIES_LABEL[w.category]} on ${w.code} are ready for ${monthName(month)}.`,
        href: `/projects/${w.code}`,
      })
    }
    return { id, month, tell }
  })
}

/** Makes one Cycle in its own transaction and sends its notices; null when that Cycle already existed. */
export async function makeCycle(workstreamId: string, month: string, madeBy: string): Promise<{ id: string } | null> {
  const made = await tx(() => writeCycle(workstreamId, month, madeBy))
  if (!made) return null
  await made.tell()
  return { id: made.id }
}

/**
 * "Create it now": makes the Cycle the job would make next (cycleToMake: this month's when it is missing, else next
 * month's) now, instead of waiting for the job, and only where the job would make one (lib/jobs/cycles.ts): a running
 * Retainer that is not archived, on an Active Project that is not archived. Anything else is put right first, and
 * nothing is written.
 */
export async function startNextCycle(actor: User, workstreamId: string, on = today()): Promise<Result<{ id: string; month: string }>> {
  const found = await retainer(actor, workstreamId)
  if (!found.ok) return found
  const { row: w, project } = found.data
  if (w.retainer_status === 'ended') return fail(ENDED)
  if (w.retainer_status === 'paused') return fail(PAUSED)
  if (w.archived_at) return fail(WORKSTREAM_ARCHIVED)
  if (project.archived_at) return fail(PROJECT_ARCHIVED)
  if (project.status !== 'active') return fail(PROJECT_NOT_ACTIVE)
  const latest = (await get<{ month: string | null }>('SELECT max(month) AS month FROM cycles WHERE workstream_id = ?', w.id))?.month ?? null
  const month = cycleToMake(latest, on)
  if (latest && latest >= month) return fail(`The ${monthName(month)} cycle is already made.`)
  const made = await makeCycle(w.id, month, actor.id)
  if (!made) return fail(`The ${monthName(month)} cycle is already made.`)
  await audit(actor, 'Started the next cycle', `${CATEGORIES_LABEL[w.category]}: ${monthName(month)}`, project.id)
  return ok({ id: made.id, month })
}

// ---- read -----------------------------------------------------------------------------------------------------

export type CycleRow = {
  id: string
  month: string
  stage_id: string | null
  stage_name: string | null
  starts_on: string
  ends_on: string
  /** The Cycle for the month of `on`, else the latest. */
  current: boolean
  tasks_total: number
  tasks_done: number
  deliverables_total: number
  deliverables_delivered: number
}

/** A Retainer's Cycles, newest first, with their counts; [] when missing, hidden or not a Retainer. A task counts when
 * it is top-level or has an assignee. */
export async function cyclesOf(viewer: User, workstreamId: string, on = today()): Promise<CycleRow[]> {
  const found = await workstreamFor(workstreamId, viewer)
  if (!found || found.row.kind !== 'retainer') return []
  const rows = await all<Omit<CycleRow, 'current'>>(
    `SELECT c.id, c.month, c.stage_id, s.name AS stage_name, c.starts_on, c.ends_on,
            (SELECT count(*)::int FROM tasks t WHERE t.cycle_id = c.id AND t.archived_at IS NULL
                AND (t.parent_id IS NULL OR t.assignee_id IS NOT NULL)) AS tasks_total,
            (SELECT count(*)::int FROM tasks t WHERE t.cycle_id = c.id AND t.archived_at IS NULL
                AND (t.parent_id IS NULL OR t.assignee_id IS NOT NULL) AND t.state = 'done') AS tasks_done,
            (SELECT count(*)::int FROM deliverables d WHERE d.cycle_id = c.id AND d.archived_at IS NULL) AS deliverables_total,
            (SELECT count(*)::int FROM deliverables d WHERE d.cycle_id = c.id AND d.archived_at IS NULL AND d.state = 'delivered') AS deliverables_delivered
       FROM cycles c LEFT JOIN workstream_stages s ON s.id = c.stage_id
      WHERE c.workstream_id = ?
      ORDER BY c.month DESC`,
    workstreamId,
  )
  const current = rows.find((r) => r.month === monthOf(on))?.id ?? rows[0]?.id
  return rows.map((r) => ({ ...r, current: r.id === current }))
}
