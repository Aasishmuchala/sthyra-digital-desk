// Tasks: the list behind the Tasks screen, one task's detail, and every operation on a task, its subtasks, "blocked
// by", comments and checklist. Subtasks go one level deep. A task counts (in this list, the dashboard, the calendar,
// search and the Team workload) when it is top-level or has an assignee; an unassigned subtask shows only inside its
// parent. "Blocked by" never reschedules anything.
//   const rows = await listTasks(viewer, { who: 'me', due: 'week' })
//   const page = await taskDetail(viewer, id)                  null when missing or hidden
//   const made = await createTask(actor, { workstreamId, title, assigneeId })     Result<{ id }>
// Every operation looks the task up through its scoped finder first ("not found" when hidden or missing, so a guess
// learns nothing), then asks can(). A Member works only on their own tasks and only on their own Projects: they give
// a task to nobody but themselves and never hand one off.
import { z } from 'zod'
import { all, get, newId, now, run, tx } from './db'
import { can, isOnProject, projectScope, taskFor, workstreamFor, type Found } from './access'
import { audit, record } from './audit'
import { taskHistory, type ActivityRow } from './activity'
import { CURRENT_CYCLE_ORDER, cycleMonthOf } from './cycle-rule'
import {
  PRIORITIES, TASK_STATES, TASK_STATES_LABEL,
  type Category, type DeliverableState, type Level, type Priority, type RetainerStatus, type TaskState, type WorkstreamKind,
} from './domain'
import { addDays, dayOf, today } from './format'
import { addedToProject, taskAssigned, taskCommented, taskForReview } from './notify/events'
import type { Project, Result, Task, TaskChecklistItem, TaskComment, User } from './types'

const NOT_ALLOWED = 'You cannot do that.'
const NOT_FOUND = 'That was not found.'
const BAD_DATE = 'Write the date as day, month and year.'
const BAD_TITLE = 'Give the task a title of 1 to 200 characters.'
const BAD_ESTIMATE = 'The estimate is 0 to 999.99 hours.'
const NO_NESTING = 'A subtask cannot have subtasks.'
const START_AFTER_DUE = 'The start date is after the due date.'
const SAME_PROJECT = 'Both tasks must be on the same project.'
const LOOP = 'That would make the tasks wait on each other.'
const BAD_PERSON = 'Choose an active Admin, Manager or Member.'
const ARCHIVED = 'Restore the task first.'

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const ok = <T>(data: T): { ok: true; data: T } => ({ ok: true, data })

/** Which tasks count: top-level, or with an assignee. `t` is the alias. */
const COUNTED = '(t.parent_id IS NULL OR t.assignee_id IS NOT NULL)'
/** True while any unarchived task `t` is blocked by is not Done. */
const BLOCKED = `EXISTS (SELECT 1 FROM task_blocks b JOIN tasks bt ON bt.id = b.blocked_by_id
                        WHERE b.task_id = t.id AND bt.archived_at IS NULL AND bt.state <> 'done')`

// ---- types ----------------------------------------------------------------------------------------------------

export type TaskFilter = {
  /** One Project's tasks, whatever its status. Without it, only Active and Paused Projects are listed. */
  projectCode?: string
  category?: Category
  /** A user id, 'me' or 'none' (unassigned). */
  who?: string
  state?: TaskState
  priority?: Priority
  /** 'week' is `on` to `on + 6`; 'soon' is up to `on + 7`, overdue included, undated left out; 'later' is after that; 'overdue' is before `on` and not Done. */
  due?: 'overdue' | 'today' | 'week' | 'later' | 'none' | 'soon'
  q?: string
  cycleId?: string
  deliverableId?: string
  /** Done tasks are left out unless asked (`state: 'done'` asks). */
  includeDone?: boolean
  /** With Done tasks included: leave out those finished before this India day ('YYYY-MM-DD'). Open tasks are untouched. */
  doneSince?: string
  /** true: only archived tasks; otherwise only unarchived ones. */
  archived?: boolean
}

export type TaskRow = Task & {
  assignee_name: string | null
  project_code: string
  project_name: string
  category: Category
  /** The parent's title, for a subtask that counts as its own row. */
  parent_title: string | null
  subtasks_total: number
  subtasks_done: number
  checklist_total: number
  checklist_done: number
  comments: number
  blocked: boolean
  /** How many unarchived, not Done tasks it waits for (what makes `blocked` true). */
  blocked_by_count: number
  reviewer_name: string | null
  can: { edit: boolean; state: boolean }
}

export type TaskDetailTask = Task & {
  assignee_name: string | null
  reviewer_name: string | null
  project_code: string
  project_name: string
  category: Category
  parent_title: string | null
  blocked: boolean
  deliverable_name: string | null
  /** The task's own Stage. */
  stage_name: string | null
  created_by_name: string | null
}

export type TaskLink = { id: string; kind: string; label: string; url: string; added_by: string | null; added_at: string }
export type RelatedTask = { id: string; title: string; state: TaskState; assignee_name: string | null; due_on: string | null }

export type TaskDetail = {
  task: TaskDetailTask
  /** Its unarchived subtasks, in order. */
  subtasks: (Task & { assignee_name: string | null; can_state: boolean })[]
  checklist: TaskChecklistItem[]
  /** Unarchived, oldest first. */
  comments: (TaskComment & { author_name: string })[]
  /** The tasks it waits for. */
  blockedBy: RelatedTask[]
  /** The tasks waiting for it. */
  blocks: RelatedTask[]
  links: TaskLink[]
  /** The changes recorded with the task as their subject (assignments, dates, moves), newest first, at most 30. */
  history: ActivityRow[]
  /** `subtask`: the viewer may add a subtask under this task (what createTask with this parent allows). `checklist`: the
   * viewer may add, tick and remove its checklist items (never on an archived task). */
  can: { edit: boolean; assign: boolean; state: boolean; comment: boolean; subtask: boolean; checklist: boolean }
}

// ---- finding and checking -------------------------------------------------------------------------------------

/** What can() needs to know about `actor` and one task. */
const ownTask = (actor: User, t: Pick<Task, 'assignee_id'>) => t.assignee_id === actor.id
const madeTask = (actor: User, t: Pick<Task, 'assignee_id' | 'created_by'>) =>
  t.created_by === actor.id && (t.assignee_id === null || t.assignee_id === actor.id)

const mayEdit = (actor: User, t: Task) => can(actor, 'task.edit', { ownTask: ownTask(actor, t), madeTask: madeTask(actor, t) })
/** The assignee may move it, and so may an Admin or Manager (a reviewer is always one of those, so being its reviewer
 * gives nobody more: someone since made a Member may no longer move it). An unassigned subtask's state is its parent's
 * assignee's to move (`parentAssignee`); nothing else about it is theirs. */
const mayState = (actor: User, t: Pick<Task, 'assignee_id' | 'parent_id'>, parentAssignee: string | null = null) =>
  can(actor, 'task.state', { ownTask: ownTask(actor, t) || (!!t.parent_id && t.assignee_id === null && parentAssignee === actor.id) })

/** The assignee of a task's parent; null for a top-level task or an unassigned parent. */
const parentAssigneeOf = async (t: Pick<Task, 'parent_id'>): Promise<string | null> =>
  t.parent_id ? ((await get<{ assignee_id: string | null }>('SELECT assignee_id FROM tasks WHERE id = ?', t.parent_id))?.assignee_id ?? null) : null

/** Found and visible first ("not found" for both), then allowed by `allowed`. */
async function editable(actor: User, id: string, allowed: (t: Task, p: Project) => boolean | Promise<boolean>): Promise<Result<Found<Task>>> {
  const hit = await taskFor(id, actor)
  if (!hit) return fail(NOT_FOUND)
  if (!(await allowed(hit.row, hit.project))) return fail(NOT_ALLOWED)
  return ok(hit)
}

const nameOf = async (userId: string | null): Promise<string | null> =>
  userId ? ((await get<{ name: string }>('SELECT name FROM users WHERE id = ?', userId))?.name ?? null) : null

/** An active Admin, Manager or Member. */
async function canWork(userId: string): Promise<boolean> {
  const u = await get<{ level: string; active: number }>('SELECT level, active FROM users WHERE id = ?', userId)
  return !!u && u.active === 1 && u.level !== 'client'
}

/** An active Admin or Manager. */
async function canReview(userId: string): Promise<boolean> {
  const u = await get<{ level: string; active: number }>('SELECT level, active FROM users WHERE id = ?', userId)
  return !!u && u.active === 1 && (u.level === 'admin' || u.level === 'manager')
}

/** Puts the person on the Project when they are not on it yet; true when added. Call inside tx(). */
async function putOnProject(projectId: string, userId: string, byId: string): Promise<boolean> {
  const { changes } = await run(
    'INSERT INTO project_members (project_id, user_id, added_by, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    projectId,
    userId,
    byId,
    now(),
  )
  return changes > 0
}

/** After the write: the record and the notice for a person just put on the Project. */
async function tellAdded(actor: User, project: Project, userId: string): Promise<void> {
  await record(actor, {
    kind: 'assignment',
    what: 'Added a member',
    subject: { type: 'project', id: project.id },
    from: null,
    to: await nameOf(userId),
    projectId: project.id,
    clientId: project.client_id,
  })
  await addedToProject(project.id, userId, actor.id)
}

const taskSubject = (id: string) => ({ type: 'task', id }) as const

/** `%q%` with `%`, `_` and `\` taken literally. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`

const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s))
const OptDay = z.preprocess((v) => (v === '' ? null : v), Day.nullable().optional())
const OptText = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(5000).nullable().optional())
const OptId = z.preprocess((v) => (v === '' ? null : v), z.string().min(1).nullable().optional())

const Fields = {
  title: z.string().trim().min(1).max(200),
  description: OptText,
  priority: z.enum(PRIORITIES).optional(),
  startOn: OptDay,
  dueOn: OptDay,
  estimateHours: z.number().min(0).max(999.99).nullable().optional(),
  stageId: OptId,
  deliverableId: OptId,
  recurring: z.boolean().optional(),
  parentId: OptId,
}

/** What a task's own fields take; empty text counts as none. */
export type TaskFields = {
  title?: string
  description?: string | null
  priority?: Priority
  startOn?: string | null
  dueOn?: string | null
  estimateHours?: number | null
  stageId?: string | null
  deliverableId?: string | null
  recurring?: boolean
  parentId?: string | null
}

function fieldError(e: z.ZodError, unknownKey = 'Check the task details.'): string {
  const bad = e.issues[0]
  const key = String(bad.path[0] ?? '')
  if (bad.code === 'unrecognized_keys') return unknownKey
  if (key === 'title') return BAD_TITLE
  if (key === 'startOn' || key === 'dueOn') return BAD_DATE
  if (key === 'estimateHours') return BAD_ESTIMATE
  if (key === 'priority') return 'Choose a priority from the list.'
  if (key === 'description') return 'Keep the description under 5000 characters.'
  return 'Check the task details.'
}

const inWorkstream = async (table: 'workstream_stages' | 'deliverables' | 'cycles', id: string | null | undefined, workstreamId: string) =>
  id == null || !!(await get(`SELECT 1 AS one FROM ${table} WHERE id = ? AND workstream_id = ?`, id, workstreamId))

/** A parent for a task on `workstreamId`: unarchived, top-level, on the same Workstream. An error, or the parent. */
async function parentFor(parentId: string, workstreamId: string, viewer: User): Promise<Result<Task>> {
  const hit = await taskFor(parentId, viewer)
  if (!hit || hit.row.archived_at) return fail(NOT_FOUND)
  return parentFits(hit.row, workstreamId)
}

/** The parent's own sentences, once it has been found: on the same Workstream, and top-level. */
function parentFits(parent: Task, workstreamId: string): Result<Task> {
  if (parent.workstream_id !== workstreamId) return fail('A subtask must be on the same workstream as its task.')
  if (parent.parent_id) return fail(NO_NESTING)
  return ok(parent)
}

// ---- reads ----------------------------------------------------------------------------------------------------

/**
 * The tasks `viewer` may see that count: top-level tasks, and subtasks with an assignee (each carrying `parent_id`
 * and `parent_title`). Only unarchived Projects and Workstreams, and, unless `projectCode` names one Project, only
 * Active or Paused Projects. A Member sees every task on their Projects; the screen starts them on `who: 'me'`.
 */
export async function listTasks(viewer: User, filter: TaskFilter = {}, on = today()): Promise<TaskRow[]> {
  const scope = projectScope(viewer)
  const where: string[] = [scope.sql, 'p.archived_at IS NULL', 'w.archived_at IS NULL', COUNTED]
  const params: string[] = [...scope.params]
  const add = (sql: string, ...values: string[]) => {
    where.push(sql)
    params.push(...values)
  }
  add(filter.archived ? 't.archived_at IS NOT NULL' : 't.archived_at IS NULL')
  if ((!filter.includeDone && filter.state !== 'done') || filter.due === 'overdue') add("t.state <> 'done'")
  else if (filter.doneSince) {
    // Done tasks finished before that India day are left out; open tasks stay.
    add("(t.state <> 'done' OR t.done_at IS NULL OR ((t.done_at::timestamptz AT TIME ZONE 'Asia/Kolkata')::date)::text >= ?)", filter.doneSince)
  }
  // Across Projects only live ones count (Active or Paused), as on the dashboard, the calendar and the Team workload.
  // One Project's own list shows its tasks whatever its status.
  if (filter.projectCode) add('p.code = ?', filter.projectCode)
  else add("p.status IN ('active', 'paused')")
  if (filter.category) add('w.category = ?', filter.category)
  if (filter.who === 'me') add('t.assignee_id = ?', viewer.id)
  else if (filter.who === 'none') add('t.assignee_id IS NULL')
  else if (filter.who) add('t.assignee_id = ?', filter.who)
  if (filter.state) add('t.state = ?', filter.state)
  if (filter.priority) add('t.priority = ?', filter.priority)
  if (filter.cycleId) add('t.cycle_id = ?', filter.cycleId)
  if (filter.deliverableId) add('t.deliverable_id = ?', filter.deliverableId)
  const weekEnd = addDays(on, 6)
  if (filter.due === 'overdue') add('t.due_on < ?', on)
  else if (filter.due === 'today') add('t.due_on = ?', on)
  else if (filter.due === 'week') add('t.due_on >= ? AND t.due_on <= ?', on, weekEnd)
  else if (filter.due === 'soon') add('t.due_on <= ?', addDays(on, 7))
  else if (filter.due === 'later') add('t.due_on > ?', weekEnd)
  else if (filter.due === 'none') add('t.due_on IS NULL')
  const q = (filter.q ?? '').trim()
  if (q) add('(t.title ILIKE ? OR t.description ILIKE ?)', like(q), like(q))

  const rows = await all<Omit<TaskRow, 'can' | 'blocked'> & { blocked: number }>(
    `SELECT t.*, u.name AS assignee_name, rv.name AS reviewer_name, ${BLOCKERS} AS blocked_by_count, p.code AS project_code, p.name AS project_name, w.category,
            pt.title AS parent_title,
            (SELECT count(*)::int FROM tasks s WHERE s.parent_id = t.id AND s.archived_at IS NULL) AS subtasks_total,
            (SELECT count(*)::int FROM tasks s WHERE s.parent_id = t.id AND s.archived_at IS NULL AND s.state = 'done') AS subtasks_done,
            (SELECT count(*)::int FROM task_checklist c WHERE c.task_id = t.id) AS checklist_total,
            (SELECT count(*)::int FROM task_checklist c WHERE c.task_id = t.id AND c.done = 1) AS checklist_done,
            (SELECT count(*)::int FROM task_comments m WHERE m.task_id = t.id AND m.archived_at IS NULL) AS comments,
            (CASE WHEN ${BLOCKED} THEN 1 ELSE 0 END) AS blocked
       FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
       LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN users rv ON rv.id = t.reviewer_id
       LEFT JOIN tasks pt ON pt.id = t.parent_id
      WHERE ${where.join(' AND ')}
      ORDER BY t.due_on IS NULL, t.due_on,
               CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
               LOWER(t.title), t.id`,
    ...params,
  )
  return rows.map((r) => ({ ...r, blocked: r.blocked === 1, can: { edit: mayEdit(viewer, r), state: mayState(viewer, r) } })) // a listed subtask has an assignee
}

/** What one task counts as blocking: unarchived and not Done. */
const BLOCKERS = `(SELECT count(*)::int FROM task_blocks b JOIN tasks bt ON bt.id = b.blocked_by_id
                    WHERE b.task_id = t.id AND bt.archived_at IS NULL AND bt.state <> 'done')`

/** The tasks `id` waits for ('blockedBy'), or the tasks waiting for it ('blocks'), that `viewer` may see. */
function related(id: string, side: 'blockedBy' | 'blocks', viewer: User): Promise<RelatedTask[]> {
  const scope = projectScope(viewer)
  const [other, self] = side === 'blockedBy' ? ['b.blocked_by_id', 'b.task_id'] : ['b.task_id', 'b.blocked_by_id']
  return all<RelatedTask>(
    `SELECT t.id, t.title, t.state, u.name AS assignee_name, t.due_on
       FROM task_blocks b JOIN tasks t ON t.id = ${other} JOIN projects p ON p.id = t.project_id
       LEFT JOIN users u ON u.id = t.assignee_id
      WHERE ${self} = ? AND t.archived_at IS NULL AND ${scope.sql}
      ORDER BY t.due_on IS NULL, t.due_on, LOWER(t.title), t.id`,
    id,
    ...scope.params,
  )
}

/**
 * One task with everything its panel shows; null when missing or hidden from `viewer`. Archived tasks answer too. A
 * task on an archived Project does not open, for anyone: the Project is hidden from everyone's tasks until it is
 * restored, and an old notice or email still points here.
 */
export async function taskDetail(viewer: User, id: string): Promise<TaskDetail | null> {
  const found = await taskFor(id, viewer)
  if (!found || found.project.archived_at) return null
  const scope = projectScope(viewer)
  const task = await get<Omit<TaskDetailTask, 'blocked'> & { blocked: number }>(
    `SELECT t.*, u.name AS assignee_name, r.name AS reviewer_name, p.code AS project_code, p.name AS project_name,
            w.category, pt.title AS parent_title, (CASE WHEN ${BLOCKED} THEN 1 ELSE 0 END) AS blocked,
            d.name AS deliverable_name, st.name AS stage_name, cb.name AS created_by_name
       FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
       LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN users r ON r.id = t.reviewer_id
       LEFT JOIN deliverables d ON d.id = t.deliverable_id LEFT JOIN workstream_stages st ON st.id = t.stage_id
       LEFT JOIN users cb ON cb.id = t.created_by
       LEFT JOIN tasks pt ON pt.id = t.parent_id
      WHERE t.id = ? AND ${scope.sql}`,
    id,
    ...scope.params,
  )
  if (!task) return null
  const [subtasks, checklist, comments, blockedBy, blocks, links, history] = await Promise.all([
    all<Task & { assignee_name: string | null }>(
      `SELECT t.*, u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
        WHERE t.parent_id = ? AND t.archived_at IS NULL ORDER BY t.sort, t.created_at, t.id`,
      id,
    ),
    all<TaskChecklistItem>('SELECT * FROM task_checklist WHERE task_id = ? ORDER BY sort, id', id),
    all<TaskComment & { author_name: string }>(
      `SELECT m.*, u.name AS author_name FROM task_comments m JOIN users u ON u.id = m.author_id
        WHERE m.task_id = ? AND m.archived_at IS NULL ORDER BY m.created_at, m.id`,
      id,
    ),
    related(id, 'blockedBy', viewer),
    related(id, 'blocks', viewer),
    all<TaskLink>(
      'SELECT id, kind, label, url, added_by, added_at FROM links WHERE task_id = ? AND archived_at IS NULL ORDER BY added_at, id',
      id,
    ),
    taskHistory(id),
  ])
  const onProject = await isOnProject(viewer.id, found.project.id)
  // What createTask with this task as parent allows: a top-level, unarchived task on an unarchived Workstream, and
  // the same can() answer for an unassigned subtask (`self` when the parent is the viewer's own).
  const parentOpen =
    !found.row.parent_id &&
    !found.row.archived_at &&
    !!(await get('SELECT 1 AS one FROM workstreams WHERE id = ? AND archived_at IS NULL', found.row.workstream_id))
  return {
    task: { ...task, blocked: task.blocked === 1 },
    subtasks: subtasks.map((s) => ({ ...s, can_state: mayState(viewer, s, found.row.assignee_id) })),
    checklist,
    comments,
    blockedBy,
    blocks,
    links,
    history,
    can: {
      edit: mayEdit(viewer, found.row),
      assign: can(viewer, 'task.assign'),
      state: mayState(viewer, found.row, await parentAssigneeOf(found.row)),
      comment: can(viewer, 'task.comment', { onProject }),
      subtask: parentOpen && can(viewer, 'task.create', { onProject, self: found.row.assignee_id === viewer.id }),
      checklist: !found.row.archived_at && mayChecklist(viewer, found.row),
    },
  }
}

// ---- the new-task dialog's choices ----------------------------------------------------------------------------

export type TaskFormOptions = {
  project: { id: string; code: string; name: string; owner_id: string | null; owner_name: string | null }
  /** Unarchived, in order. `cycle_id` is the Cycle a new task would go into (null for Fixed-scope). */
  workstreams: { id: string; category: Category; kind: WorkstreamKind; retainer_status: RetainerStatus | null; cycle_id: string | null }[]
  /** Each unarchived Workstream's Stages, in order. */
  stages: { id: string; name: string; workstream_id: string }[]
  /** Unarchived and not Delivered. */
  deliverables: { id: string; name: string; workstream_id: string; cycle_id: string | null; state: DeliverableState }[]
  /** Who the viewer may assign: people on the Project first, then by name. */
  people: { id: string; name: string; level: Level; on_project: boolean }[]
  /** Active Admins and Managers. */
  reviewers: { id: string; name: string }[]
  /** The Project's open tasks, subtasks included: the choices for "blocked by". */
  tasks: { id: string; title: string; state: TaskState; assignee_name: string | null }[]
}

/**
 * What the new-task dialog offers on one Project; null when `viewer` cannot see it, or when it is archived (an
 * archived Project takes no new task until it is restored). `people` follows createTask's rule for giving a task away
 * (`task.assign`): anyone else gets only themselves. A Retainer's Cycle is its current one on `on` (lib/cycle-rule.ts),
 * as createTask picks it.
 */
export async function taskFormOptions(viewer: User, projectCode: string, on = today()): Promise<TaskFormOptions | null> {
  const scope = projectScope(viewer)
  const project = await get<TaskFormOptions['project']>(
    `SELECT p.id, p.code, p.name, p.owner_id, o.name AS owner_name FROM projects p LEFT JOIN users o ON o.id = p.owner_id
      WHERE p.code = ? AND p.archived_at IS NULL AND ${scope.sql}`,
    projectCode,
    ...scope.params,
  )
  if (!project) return null
  const [workstreams, stages, deliverables, people, reviewers, tasks] = await Promise.all([
    all<TaskFormOptions['workstreams'][number]>(
      `SELECT w.id, w.category, w.kind, w.retainer_status,
              (SELECT c.id FROM cycles c WHERE c.workstream_id = w.id AND w.kind = 'retainer' ORDER BY ${CURRENT_CYCLE_ORDER} LIMIT 1) AS cycle_id
         FROM workstreams w WHERE w.project_id = ? AND w.archived_at IS NULL ORDER BY w.sort, w.created_at, w.id`,
      cycleMonthOf(on),
      project.id,
    ),
    all<TaskFormOptions['stages'][number]>(
      `SELECT s.id, s.name, s.workstream_id FROM workstream_stages s JOIN workstreams w ON w.id = s.workstream_id
        WHERE w.project_id = ? AND w.archived_at IS NULL ORDER BY w.sort, w.created_at, w.id, s.sort, s.created_at, s.id`,
      project.id,
    ),
    all<TaskFormOptions['deliverables'][number]>(
      `SELECT d.id, d.name, d.workstream_id, d.cycle_id, d.state
         FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id
        WHERE w.project_id = ? AND w.archived_at IS NULL AND d.archived_at IS NULL AND d.state <> 'delivered'
        ORDER BY w.sort, w.created_at, LOWER(d.name), d.id`,
      project.id,
    ),
    all<Omit<TaskFormOptions['people'][number], 'on_project'> & { on_project: number }>(
      `SELECT u.id, u.name, u.level, (EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = ? AND m.user_id = u.id))::int AS on_project
         FROM users u WHERE u.active = 1 AND u.level IN ('admin', 'manager', 'member') ${can(viewer, 'task.assign') ? '' : 'AND u.id = ?'}
        ORDER BY on_project DESC, LOWER(u.name), u.id`,
      project.id,
      ...(can(viewer, 'task.assign') ? [] : [viewer.id]),
    ),
    all<TaskFormOptions['reviewers'][number]>(
      "SELECT id, name FROM users WHERE active = 1 AND level IN ('admin', 'manager') ORDER BY LOWER(name), id",
    ),
    all<TaskFormOptions['tasks'][number]>(
      `SELECT t.id, t.title, t.state, u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
        WHERE t.project_id = ? AND t.archived_at IS NULL AND t.state <> 'done' ORDER BY LOWER(t.title), t.id`,
      project.id,
    ),
  ])
  return { project, workstreams, stages, deliverables, people: people.map((u) => ({ ...u, on_project: u.on_project === 1 })), reviewers, tasks }
}

// ---- making and changing a task -------------------------------------------------------------------------------

const CreateInput = z.object({ workstreamId: z.string().min(1), assigneeId: OptId, cycleId: OptId, ...Fields })
export type CreateTaskInput = TaskFields & { workstreamId: string; title: string; assigneeId?: string | null; cycleId?: string | null }

/**
 * Adds a task (or, with `parentId`, a subtask) to a Workstream. A Member adds only their own: assigned to themselves
 * or under their own task, on a Project they are on. On a Retainer with no `cycleId` it joins the parent's Cycle, else
 * the Retainer's current Cycle on `on` (lib/cycle-rule.ts: the month's, else the latest). Only an Admin or a Manager
 * sets `recurring`. An assignee not yet on the Project is put on it.
 */
export async function createTask(actor: User, input: CreateTaskInput, on = today()): Promise<Result<{ id: string }>> {
  const ws = await workstreamFor(String(input?.workstreamId ?? ''), actor)
  if (!ws || ws.row.archived_at) return fail(NOT_FOUND)
  const project = ws.project
  // The parent is found first (missing, hidden or archived: not found), then permission, then the parent's own sentences.
  let parent: Task | null = null
  if (input.parentId) {
    const hit = await taskFor(input.parentId, actor)
    if (!hit || hit.row.archived_at) return fail(NOT_FOUND)
    parent = hit.row
  }
  const assigneeId = input.assigneeId || null
  const self = assigneeId === actor.id || (!!parent && parent.assignee_id === actor.id)
  const onProject = await isOnProject(actor.id, project.id)
  if (!can(actor, 'task.create', { onProject, self })) return fail(NOT_ALLOWED)
  // Giving a task to someone else is assigning it.
  if (assigneeId && assigneeId !== actor.id && !can(actor, 'task.assign')) return fail(NOT_ALLOWED)
  if (parent) {
    const fits = parentFits(parent, ws.row.id)
    if (!fits.ok) return fits
  }
  // A repeating task is copied into every later Cycle: only an Admin or a Manager sets one.
  if (input.recurring === true && !can(actor, 'task.assign')) return fail(NOT_ALLOWED)

  const parsed = CreateInput.safeParse(input)
  if (!parsed.success) return fail(fieldError(parsed.error))
  const v = parsed.data
  if (v.startOn && v.dueOn && v.startOn > v.dueOn) return fail(START_AFTER_DUE)
  if (!(await inWorkstream('workstream_stages', v.stageId, ws.row.id))) return fail('Choose a stage of this workstream.')
  if (!(await inWorkstream('deliverables', v.deliverableId, ws.row.id))) return fail('Choose a deliverable of this workstream.')
  if (!(await inWorkstream('cycles', v.cycleId, ws.row.id))) return fail('Choose a cycle of this workstream.')
  if (assigneeId && !(await canWork(assigneeId))) return fail(BAD_PERSON)

  let cycleId = v.cycleId ?? null
  if (!cycleId && ws.row.kind === 'retainer') {
    cycleId =
      parent?.cycle_id ??
      (await get<{ id: string }>(`SELECT c.id FROM cycles c WHERE c.workstream_id = ? ORDER BY ${CURRENT_CYCLE_ORDER} LIMIT 1`, ws.row.id, cycleMonthOf(on)))?.id ??
      null
  }

  const id = newId()
  const added = await tx(async () => {
    const added = assigneeId ? await putOnProject(project.id, assigneeId, actor.id) : false
    const sort = await get<{ n: number }>(
      `SELECT COALESCE(max(sort) + 1, 0)::int AS n FROM tasks WHERE workstream_id = ? AND ${parent ? 'parent_id = ?' : 'parent_id IS NULL'}`,
      ...(parent ? [ws.row.id, parent.id] : [ws.row.id]),
    )
    await run(
      `INSERT INTO tasks (id, project_id, workstream_id, cycle_id, stage_id, deliverable_id, parent_id, title, description,
                          assignee_id, priority, start_on, due_on, estimate_hours, recurring, sort, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, project.id, ws.row.id, cycleId, v.stageId ?? null, v.deliverableId ?? null, parent?.id ?? null, v.title,
      v.description ?? null, assigneeId, v.priority ?? 'normal', v.startOn ?? null, v.dueOn ?? null, v.estimateHours ?? null,
      v.recurring ? 1 : 0, sort?.n ?? 0, actor.id, now(),
    )
    return added
  })
  if (added && assigneeId) await tellAdded(actor, project, assigneeId)
  if (assigneeId) {
    await record(actor, {
      kind: 'assignment', what: 'Assigned the task', subject: taskSubject(id), from: null, to: await nameOf(assigneeId),
      detail: v.title, projectId: project.id, clientId: project.client_id,
    })
    await taskAssigned(id, actor.id)
  } else {
    await audit(actor, 'Added a task', v.title, project.id)
  }
  return ok({ id })
}

const UpdateInput = z.object(Fields).partial().strict()

/** Changes a task's own fields; each changed date is recorded. Never the assignee (that is assignTask) and never the
 * state (setTaskState). A task with subtasks cannot become a subtask. */
export async function updateTask(actor: User, id: string, fields: TaskFields): Promise<Result> {
  const found = await editable(actor, id, (t) => mayEdit(actor, t))
  if (!found.ok) return found
  const t = found.data.row
  if (t.archived_at) return fail(ARCHIVED)
  if (fields?.recurring === true && !t.recurring && !can(actor, 'task.assign')) return fail(NOT_ALLOWED)
  const parsed = UpdateInput.safeParse(fields)
  if (!parsed.success) return fail(fieldError(parsed.error, 'Only the task’s own details change here; assigning is separate.'))
  const v = parsed.data
  const next = {
    title: v.title ?? t.title,
    description: v.description !== undefined ? (v.description ?? null) : t.description,
    priority: v.priority ?? t.priority,
    start_on: v.startOn !== undefined ? (v.startOn ?? null) : t.start_on,
    due_on: v.dueOn !== undefined ? (v.dueOn ?? null) : t.due_on,
    estimate_hours: v.estimateHours !== undefined ? (v.estimateHours ?? null) : t.estimate_hours,
    stage_id: v.stageId !== undefined ? (v.stageId ?? null) : t.stage_id,
    deliverable_id: v.deliverableId !== undefined ? (v.deliverableId ?? null) : t.deliverable_id,
    recurring: v.recurring !== undefined ? (v.recurring ? 1 : 0) : t.recurring,
    parent_id: v.parentId !== undefined ? (v.parentId ?? null) : t.parent_id,
  }
  if (next.start_on && next.due_on && next.start_on > next.due_on) return fail(START_AFTER_DUE)
  if (!(await inWorkstream('workstream_stages', next.stage_id, t.workstream_id))) return fail('Choose a stage of this workstream.')
  if (!(await inWorkstream('deliverables', next.deliverable_id, t.workstream_id))) return fail('Choose a deliverable of this workstream.')
  if (next.parent_id && next.parent_id !== t.parent_id) {
    if (next.parent_id === t.id) return fail(NO_NESTING)
    const p = await parentFor(next.parent_id, t.workstream_id, actor)
    if (!p.ok) return p
    if (await get('SELECT 1 AS one FROM tasks WHERE parent_id = ? AND archived_at IS NULL LIMIT 1', t.id)) {
      return fail('A task with subtasks cannot become a subtask.')
    }
  }
  await tx(async () => {
    await run(
      `UPDATE tasks SET title = ?, description = ?, priority = ?, start_on = ?, due_on = ?, estimate_hours = ?, stage_id = ?,
                        deliverable_id = ?, recurring = ?, parent_id = ? WHERE id = ?`,
      next.title, next.description, next.priority, next.start_on, next.due_on, next.estimate_hours, next.stage_id,
      next.deliverable_id, next.recurring, next.parent_id, id,
    )
  })
  const b = { subject: taskSubject(id), detail: next.title, projectId: found.data.project.id, clientId: found.data.project.client_id }
  if (next.start_on !== t.start_on) await record(actor, { ...b, kind: 'dates', what: 'Changed the start date', from: t.start_on, to: next.start_on })
  if (next.due_on !== t.due_on) await record(actor, { ...b, kind: 'dates', what: 'Changed the due date', from: t.due_on, to: next.due_on })
  return ok(null)
}

/** Gives the task to someone, or to nobody. Admin and Manager only. The person is put on the Project if need be. */
export async function assignTask(actor: User, id: string, assigneeId: string | null): Promise<Result> {
  const found = await editable(actor, id, () => can(actor, 'task.assign'))
  if (!found.ok) return found
  const { row: t, project } = found.data
  if (t.archived_at) return fail(ARCHIVED)
  const to = assigneeId || null
  if (to && !(await canWork(to))) return fail(BAD_PERSON)
  if (to === t.assignee_id) return ok(null)
  const added = await tx(async () => {
    const added = to ? await putOnProject(project.id, to, actor.id) : false
    await run('UPDATE tasks SET assignee_id = ? WHERE id = ?', to, id)
    return added
  })
  if (added && to) await tellAdded(actor, project, to)
  await record(actor, {
    kind: 'assignment', what: to ? 'Assigned the task' : 'Unassigned the task', subject: taskSubject(id),
    from: await nameOf(t.assignee_id), to: await nameOf(to), detail: t.title, projectId: project.id, clientId: project.client_id,
  })
  if (to) await taskAssigned(id, actor.id)
  return ok(null)
}

/**
 * Moves a task to another state. Entering In review sets its reviewer (`reviewerId`, an Admin or Manager, else the
 * Project's Manager) and tells them; Done sets `done_at`, leaving Done clears it. The reviewer moves it out of In
 * review as the Admin or Manager they are. On a task already In review, a different `reviewerId` changes the reviewer
 * (whoever may move it there may) and tells the new one; the same one, or none, changes nothing.
 */
export async function setTaskState(actor: User, id: string, state: TaskState, opts: { reviewerId?: string | null } = {}): Promise<Result> {
  const found = await editable(actor, id, async (t) => mayState(actor, t, await parentAssigneeOf(t)))
  if (!found.ok) return found
  const { row: t, project } = found.data
  if (t.archived_at) return fail(ARCHIVED)
  if (!(TASK_STATES as readonly string[]).includes(state)) return fail('Choose a state from the list.')
  if (state === t.state) {
    if (state !== 'in_review' || !opts.reviewerId || opts.reviewerId === t.reviewer_id) return ok(null)
    if (!(await canReview(opts.reviewerId))) return fail('Choose an Admin or Manager to review it.')
    const to = opts.reviewerId
    await tx(async () => {
      await run('UPDATE tasks SET reviewer_id = ? WHERE id = ?', to, id)
    })
    await audit(actor, 'Changed the reviewer', `${t.title}: ${(await nameOf(t.reviewer_id)) ?? 'nobody'} → ${await nameOf(to)}`, project.id)
    await taskForReview(id, actor.id)
    return ok(null)
  }
  let reviewer: string | null = null
  if (state === 'in_review') {
    if (opts.reviewerId) {
      if (!(await canReview(opts.reviewerId))) return fail('Choose an Admin or Manager to review it.')
      reviewer = opts.reviewerId
    } else {
      reviewer = project.owner_id && (await canReview(project.owner_id)) ? project.owner_id : null
    }
  }
  await tx(async () => {
    await run(
      `UPDATE tasks SET state = ?, reviewer_id = ?, done_at = ? WHERE id = ?`,
      state,
      state === 'in_review' ? reviewer : null,
      state === 'done' ? now() : null,
      id,
    )
  })
  await record(actor, {
    kind: 'other', what: 'Moved a task', subject: taskSubject(id), from: TASK_STATES_LABEL[t.state], to: TASK_STATES_LABEL[state],
    detail: t.title, projectId: project.id, clientId: project.client_id,
  })
  if (state === 'in_review') await taskForReview(id, actor.id)
  return ok(null)
}

/** Archives a task with its subtasks. */
export async function archiveTask(actor: User, id: string): Promise<Result> {
  const found = await editable(actor, id, (t) => mayEdit(actor, t))
  if (!found.ok) return found
  const t = found.data.row
  if (t.archived_at) return ok(null)
  await tx(async () => {
    await run('UPDATE tasks SET archived_at = ? WHERE (id = ? OR parent_id = ?) AND archived_at IS NULL', now(), id, id)
  })
  await audit(actor, 'Archived a task', t.title, found.data.project.id)
  return ok(null)
}

/** Brings back a task and the subtasks archived with it. A subtask comes back only under a shown task. */
export async function restoreTask(actor: User, id: string): Promise<Result> {
  const found = await editable(actor, id, (t) => mayEdit(actor, t))
  if (!found.ok) return found
  const t = found.data.row
  if (!t.archived_at) return ok(null)
  if (t.parent_id && (await get('SELECT 1 AS one FROM tasks WHERE id = ? AND archived_at IS NOT NULL', t.parent_id))) {
    return fail('Restore its task first.')
  }
  await tx(async () => {
    await run('UPDATE tasks SET archived_at = NULL WHERE id = ? OR (parent_id = ? AND archived_at = ?)', id, id, t.archived_at)
  })
  await audit(actor, 'Restored a task', t.title, found.data.project.id)
  return ok(null)
}

// ---- blocked by -----------------------------------------------------------------------------------------------

/** `taskId` waits for `blockedById`. Both on one Project, and never a loop. Nothing is rescheduled. */
export async function addBlockedBy(actor: User, taskId: string, blockedById: string): Promise<Result> {
  const found = await taskFor(taskId, actor)
  const other = await taskFor(blockedById, actor)
  if (!found || !other) return fail(NOT_FOUND)
  if (!mayEdit(actor, found.row)) return fail(NOT_ALLOWED)
  if (found.row.archived_at) return fail(ARCHIVED)
  if (other.row.archived_at) return fail(NOT_FOUND)
  if (found.project.id !== other.project.id) return fail(SAME_PROJECT)
  if (taskId === blockedById) return fail(LOOP)
  const refused = await tx(async (): Promise<string | null> => {
    // One link at a time per Project, so two opposite links added at once cannot both pass the check below.
    await run('SELECT pg_advisory_xact_lock(hashtext(?::text))', `task_blocks:${found.project.id}`)
    // Everything blockedById waits for, directly or not: reaching taskId would close a loop.
    const loop = await get(
      `WITH RECURSIVE up(id) AS (
         SELECT blocked_by_id FROM task_blocks WHERE task_id = ?
         UNION SELECT b.blocked_by_id FROM task_blocks b JOIN up ON b.task_id = up.id
       ) SELECT 1 AS one FROM up WHERE id = ? LIMIT 1`,
      blockedById,
      taskId,
    )
    if (loop) return LOOP
    await run('INSERT INTO task_blocks (task_id, blocked_by_id) VALUES (?, ?) ON CONFLICT DO NOTHING', taskId, blockedById)
    return null
  })
  if (refused) return fail(refused)
  await audit(actor, 'Marked a task blocked', `${found.row.title} waits for ${other.row.title}`, found.project.id)
  return ok(null)
}

/** `taskId` stops waiting for `blockedById`; not found when it was not waiting for it. */
export async function removeBlockedBy(actor: User, taskId: string, blockedById: string): Promise<Result> {
  const found = await editable(actor, taskId, (t) => mayEdit(actor, t))
  if (!found.ok) return found
  if (typeof blockedById !== 'string') return fail(NOT_FOUND)
  const { changes } = await tx(() => run('DELETE FROM task_blocks WHERE task_id = ? AND blocked_by_id = ?', taskId, blockedById))
  // Nothing to clear: an id that names no "blocked by" of this task, as removeMember answers for no such member.
  if (changes === 0) return fail(NOT_FOUND)
  await audit(actor, 'Cleared a blocked by', found.data.row.title, found.data.project.id)
  return ok(null)
}

// ---- comments -------------------------------------------------------------------------------------------------

const commentOk = (body: unknown): body is string => typeof body === 'string' && body.trim().length >= 1 && body.trim().length <= 5000
const BAD_COMMENT = 'Write a comment of 1 to 5000 characters.'

/** Anyone on the Project may comment; the assignee and the creator are told. */
export async function addComment(actor: User, taskId: string, body: string): Promise<Result<{ id: string }>> {
  const found = await editable(actor, taskId, async (_t, p) => can(actor, 'task.comment', { onProject: await isOnProject(actor.id, p.id) }))
  if (!found.ok) return found
  if (found.data.row.archived_at) return fail(ARCHIVED)
  if (!commentOk(body)) return fail(BAD_COMMENT)
  const id = newId()
  await tx(async () => {
    await run('INSERT INTO task_comments (id, task_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)', id, taskId, actor.id, body.trim(), now())
  })
  await audit(actor, 'Commented on a task', found.data.row.title, found.data.project.id)
  await taskCommented(taskId, actor.id)
  return ok({ id })
}

/** One unarchived comment and its task's Project, when `viewer` may see that task. */
async function commentFor(id: string, viewer: User): Promise<{ comment: TaskComment; found: Found<Task> } | null> {
  if (typeof id !== 'string') return null
  const comment = await get<TaskComment>('SELECT * FROM task_comments WHERE id = ? AND archived_at IS NULL', id)
  if (!comment) return null
  const found = await taskFor(comment.task_id, viewer)
  return found ? { comment, found } : null
}

/** Its author changes the words. */
export async function editComment(actor: User, commentId: string, body: string): Promise<Result> {
  const hit = await commentFor(commentId, actor)
  if (!hit) return fail(NOT_FOUND)
  const onProject = await isOnProject(actor.id, hit.found.project.id)
  if (hit.comment.author_id !== actor.id || !can(actor, 'task.comment', { onProject })) return fail(NOT_ALLOWED)
  if (!commentOk(body)) return fail(BAD_COMMENT)
  if (body.trim() === hit.comment.body) return ok(null)
  await tx(async () => {
    await run('UPDATE task_comments SET body = ?, edited_at = ? WHERE id = ?', body.trim(), now(), commentId)
  })
  await audit(actor, 'Edited a comment', hit.found.row.title, hit.found.project.id)
  return ok(null)
}

/** Its author, an Admin or a Manager takes a comment down. */
export async function archiveComment(actor: User, commentId: string): Promise<Result> {
  const hit = await commentFor(commentId, actor)
  if (!hit) return fail(NOT_FOUND)
  const onProject = await isOnProject(actor.id, hit.found.project.id)
  const mine = hit.comment.author_id === actor.id && can(actor, 'task.comment', { onProject })
  const lead = can(actor, 'task.assign') // Admin and Manager
  if (!mine && !lead) return fail(NOT_ALLOWED)
  await tx(async () => {
    await run('UPDATE task_comments SET archived_at = ? WHERE id = ?', now(), commentId)
  })
  await audit(actor, 'Removed a comment', hit.found.row.title, hit.found.project.id)
  return ok(null)
}

// ---- checklist ------------------------------------------------------------------------------------------------

const itemOk = (text: unknown): text is string => typeof text === 'string' && text.trim().length >= 1 && text.trim().length <= 200
const mayChecklist = (actor: User, t: Task) => can(actor, 'task.checklist', { ownTask: ownTask(actor, t) })

/** One checklist item and its task's Project, when `viewer` may see that task. */
async function itemFor(id: string, viewer: User): Promise<{ item: TaskChecklistItem; found: Found<Task> } | null> {
  if (typeof id !== 'string') return null
  const item = await get<TaskChecklistItem>('SELECT * FROM task_checklist WHERE id = ?', id)
  if (!item) return null
  const found = await taskFor(item.task_id, viewer)
  return found ? { item, found } : null
}

export async function addChecklistItem(actor: User, taskId: string, text: string): Promise<Result<{ id: string }>> {
  const found = await editable(actor, taskId, (t) => mayChecklist(actor, t))
  if (!found.ok) return found
  if (found.data.row.archived_at) return fail(ARCHIVED)
  if (!itemOk(text)) return fail('Write an item of 1 to 200 characters.')
  const id = newId()
  await tx(async () => {
    const sort = await get<{ n: number }>('SELECT COALESCE(max(sort) + 1, 0)::int AS n FROM task_checklist WHERE task_id = ?', taskId)
    await run('INSERT INTO task_checklist (id, task_id, text, sort) VALUES (?, ?, ?, ?)', id, taskId, text.trim(), sort?.n ?? 0)
  })
  return ok({ id })
}

export async function toggleChecklistItem(actor: User, itemId: string, done: boolean): Promise<Result> {
  const hit = await itemFor(itemId, actor)
  if (!hit) return fail(NOT_FOUND)
  if (!mayChecklist(actor, hit.found.row)) return fail(NOT_ALLOWED)
  if (hit.found.row.archived_at) return fail(ARCHIVED)
  if (!!hit.item.done === done) return ok(null)
  await tx(async () => {
    await run(
      'UPDATE task_checklist SET done = ?, done_by = ?, done_at = ? WHERE id = ?',
      done ? 1 : 0,
      done ? actor.id : null,
      done ? now() : null,
      itemId,
    )
  })
  return ok(null)
}

export async function removeChecklistItem(actor: User, itemId: string): Promise<Result> {
  const hit = await itemFor(itemId, actor)
  if (!hit) return fail(NOT_FOUND)
  if (!mayChecklist(actor, hit.found.row)) return fail(NOT_ALLOWED)
  if (hit.found.row.archived_at) return fail(ARCHIVED)
  await tx(() => run('DELETE FROM task_checklist WHERE id = ?', itemId))
  return ok(null)
}
