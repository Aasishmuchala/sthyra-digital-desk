// Who may do what, and which rows a person may see. Every operation in lib/ asks can() before it writes; every read
// narrows its rows with projectScope() or one of the *For() helpers below.
//   can(user, 'task.edit', { ownTask: true })    pure: the caller works the flags out and passes them in
//   const scope = projectScope(viewer)           `WHERE ${scope.sql}`, ...scope.params
//   const hit = await taskFor(id, viewer)        null when missing or hidden (the same answer for both)
// The rule table is docs/decisions.md 14, 26, 28 and 29, written out cell for cell. None of these reads money: the
// money figures live in lib/money.ts only.
import { notFound } from 'next/navigation'
import { get } from './db'
import type { DeliverableState } from './domain'
import type { Cycle, Deliverable, Milestone, Project, Task, User, Workstream } from './types'

export type Action =
  | 'settings.people'
  | 'settings.design'
  | 'settings.activity'
  | 'settings.outbox'
  | 'figures.company'
  | 'templates.edit'
  | 'client.view'
  | 'client.edit'
  | 'enquiry.view'
  | 'enquiry.edit'
  | 'money.view'
  | 'money.edit'
  | 'project.create'
  | 'project.edit'
  | 'project.view'
  | 'workstream.edit'
  | 'deliverable.edit'
  | 'deliverable.state'
  | 'link.add'
  | 'link.archive'
  | 'task.create'
  | 'task.edit'
  | 'task.assign'
  | 'task.state'
  | 'task.checklist'
  | 'task.comment'
  | 'team.directory'
  | 'dashboard.view'
  | 'calendar.view'
  | 'search.use'
  | 'team.workload'

/**
 * What the caller knows about the thing being acted on.
 *   onProject  the actor is in project_members for that Project
 *   ownTask    the actor is the task's assignee
 *   madeTask   the actor created the task, and it is unassigned or assigned to them
 *   worksOn    worksOnDeliverable() below
 *   self       the thing is the actor's own (a new task assigned to them, or under their own task; their own workload)
 *   addedByMe  the actor added the link
 *   from, to   a Deliverable's state now and the state asked for
 */
export type Ctx = {
  onProject?: boolean
  ownTask?: boolean
  madeTask?: boolean
  worksOn?: boolean
  self?: boolean
  addedByMe?: boolean
  from?: DeliverableState
  to?: DeliverableState
}

/** Every action, for tests and for screens that list them. */
export const ACTIONS: readonly Action[] = [
  'settings.people', 'settings.design', 'settings.activity', 'settings.outbox', 'figures.company',
  'templates.edit',
  'client.view', 'client.edit', 'enquiry.view', 'enquiry.edit',
  'money.view', 'money.edit',
  'project.create', 'project.edit', 'project.view',
  'workstream.edit', 'deliverable.edit', 'deliverable.state',
  'link.add', 'link.archive',
  'task.create', 'task.edit', 'task.assign', 'task.state', 'task.checklist', 'task.comment',
  'team.directory', 'dashboard.view', 'calendar.view', 'search.use', 'team.workload',
]

/** Admin alone. */
const ADMIN_ONLY = new Set<Action>(['settings.people', 'settings.design', 'settings.activity', 'settings.outbox', 'figures.company'])

/** Where a Member may move a Deliverable from, and to: as far as Internal review, never to or from the Client. */
const MEMBER_FROM = new Set<DeliverableState>(['not_started', 'in_progress', 'internal_review', 'changes_requested'])
const MEMBER_TO = new Set<DeliverableState>(['not_started', 'in_progress', 'internal_review'])

/** A Member's answer, from the context flags. Actions not named here are Admin and Manager only. */
function memberMay(action: Action, c: Ctx): boolean {
  switch (action) {
    case 'project.view':
    case 'link.add':
    case 'task.comment':
      return !!c.onProject
    case 'deliverable.state':
      return !!c.worksOn && !!c.from && MEMBER_FROM.has(c.from) && !!c.to && MEMBER_TO.has(c.to)
    case 'link.archive':
      return !!c.addedByMe
    case 'task.create':
      return !!c.onProject && !!c.self
    case 'task.edit':
      return !!c.ownTask || !!c.madeTask
    case 'task.state':
    case 'task.checklist':
      return !!c.ownTask
    case 'team.directory':
    case 'dashboard.view':
    case 'calendar.view':
    case 'search.use':
      return true
    case 'team.workload':
      return !!c.self
    default:
      return false
  }
}

/** May `actor` do `action`? Never queries: the caller passes what it knows in `ctx`. Inactive people and the Client
 * Level may do nothing. */
export function can(actor: User | null | undefined, action: Action, ctx: Ctx = {}): boolean {
  if (!actor || actor.active !== 1) return false
  // One rule for every Level: each "Changes requested" is a Revision round, so it only follows "With client".
  if (action === 'deliverable.state' && ctx.to === 'changes_requested' && ctx.from !== 'with_client') return false
  switch (actor.level) {
    case 'admin':
      return true
    case 'manager':
      return !ADMIN_ONLY.has(action)
    case 'member':
      return memberMay(action, ctx)
    default:
      return false
  }
}

/** Is the person in project_members for that Project? */
export async function isOnProject(userId: string, projectId: string): Promise<boolean> {
  return !!(await get('SELECT 1 AS one FROM project_members WHERE project_id = ? AND user_id = ?', projectId, userId))
}

/** Does the person work on the Deliverable: its owner, or the assignee of an unarchived task linked to it? */
export async function worksOnDeliverable(userId: string, deliverableId: string): Promise<boolean> {
  const hit = await get(
    `SELECT 1 AS one FROM deliverables d
      WHERE d.id = ?
        AND (d.owner_id = ?
             OR EXISTS (SELECT 1 FROM tasks t WHERE t.deliverable_id = d.id AND t.assignee_id = ? AND t.archived_at IS NULL))`,
    deliverableId,
    userId,
    userId,
  )
  return !!hit
}

/** The Projects `viewer` may see, as a WHERE condition on `<alias>.id`: every one for Admin and Manager, the ones they
 * are on for a Member, none for anyone else. */
export function projectScope(viewer: User | null | undefined, alias = 'p'): { sql: string; params: string[] } {
  if (!viewer || viewer.active !== 1) return { sql: 'FALSE', params: [] }
  if (viewer.level === 'admin' || viewer.level === 'manager') return { sql: 'TRUE', params: [] }
  if (viewer.level === 'member') {
    return { sql: `${alias}.id IN (SELECT project_id FROM project_members WHERE user_id = ?)`, params: [viewer.id] }
  }
  return { sql: 'FALSE', params: [] }
}

/** A Project's columns, named one by one so no money column is ever selected. */
const PROJECT_COLUMNS = [
  'id', 'client_id', 'enquiry_id', 'code', 'name', 'status', 'priority', 'brief', 'objectives', 'scope', 'assumptions',
  'owner_id', 'start_on', 'due_on', 'status_changed_on', 'status_note', 'created_by', 'created_at', 'archived_at',
]
const projectColumns = (alias: string) => PROJECT_COLUMNS.map((c) => `${alias}.${c}`).join(', ')

async function visibleProject(where: string, value: string, viewer: User): Promise<Project | null> {
  // A tampered call may send anything where an id belongs: only text can name a row.
  if (typeof value !== 'string') return null
  const scope = projectScope(viewer)
  const row = await get<Project>(`SELECT ${projectColumns('p')} FROM projects p WHERE p.${where} = ? AND ${scope.sql}`, value, ...scope.params)
  return row ?? null
}

/** For pages: the Project with this code, or the not-found page when it is missing or hidden from `viewer`. */
export async function requireProject(code: string, viewer: User): Promise<Project> {
  const project = await visibleProject('code', code, viewer)
  if (!project) notFound()
  return project
}

export type Found<T> = { row: T; project: Project }

/** The Project, when `viewer` may see it. */
export async function projectFor(id: string, viewer: User): Promise<Found<Project> | null> {
  const project = await visibleProject('id', id, viewer)
  return project ? { row: project, project } : null
}

/** One row of `table` and the Project it belongs to, when `viewer` may see that Project. `projectSql` reaches the
 * Project's id from the row (aliased `x`). */
async function childFor<T>(table: string, projectSql: string, id: string, viewer: User): Promise<Found<T> | null> {
  if (typeof id !== 'string') return null
  const hit = await get<T & { project_id_of: string }>(`SELECT x.*, ${projectSql} AS project_id_of FROM ${table} x WHERE x.id = ?`, id)
  if (!hit) return null
  const { project_id_of: projectId, ...row } = hit
  const project = await visibleProject('id', projectId, viewer)
  return project ? { row: row as T, project } : null
}

const VIA_WORKSTREAM = '(SELECT w.project_id FROM workstreams w WHERE w.id = x.workstream_id)'

export const workstreamFor = (id: string, viewer: User) => childFor<Workstream>('workstreams', 'x.project_id', id, viewer)
export const cycleFor = (id: string, viewer: User) => childFor<Cycle>('cycles', VIA_WORKSTREAM, id, viewer)
export const milestoneFor = (id: string, viewer: User) => childFor<Milestone>('milestones', VIA_WORKSTREAM, id, viewer)
export const deliverableFor = (id: string, viewer: User) => childFor<Deliverable>('deliverables', VIA_WORKSTREAM, id, viewer)
export const taskFor = (id: string, viewer: User) => childFor<Task>('tasks', 'x.project_id', id, viewer)
