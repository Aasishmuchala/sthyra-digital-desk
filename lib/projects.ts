// Projects: the reads behind the Projects list and a Project's page, and the operations on a Project, its members and
// its Contacts. Reads answer only for the Projects `viewer` may see (projectScope) and carry no money: screens ask
// lib/money.ts for that. Delayed and progress are worked out here from dates and Stages (lib/delayed.ts, lib/progress.ts).
//   const list = await listProjects(viewer, { status: 'active', q: 'kaveri' })
//   const page = await projectPage(viewer, 'SD-26-001')       null when missing or hidden
//   const made = await createProject(actor, { clientId, enquiryId, name })     Result<{ id, code }>
import { z } from 'zod'
import { all, get, newId, now, run, tx } from './db'
import { can, projectFor, projectScope } from './access'
import { record } from './audit'
import { projectDelayed, workstreamDelayed, type MilestoneDates } from './delayed'
import { PRIORITIES, PROJECT_STATUSES, PROJECT_STATUSES_LABEL, type Category, type Level, type Priority, type ProjectStatus, type RetainerStatus, type WorkstreamKind } from './domain'
import { today } from './format'
import { addedToProject } from './notify/events'
import { projectProgress, workstreamProgress } from './progress'
import type { Project, Result, User } from './types'

const NOT_ALLOWED = 'You cannot do that.'
const NOT_FOUND = 'That was not found.'

export type ProjectRow = {
  id: string
  code: string
  name: string
  client_id: string
  client_name: string
  status: ProjectStatus
  priority: Priority
  owner_name: string | null
  start_on: string | null
  due_on: string | null
  status_changed_on: string | null
  status_note: string | null
  progress: number | null
  delayed: boolean
  /** How many of its Workstreams are Blocked. */
  blocked: number
  categories: Category[]
  archived_at: string | null
}

export type ProjectPageWorkstream = {
  id: string
  category: Category
  kind: WorkstreamKind
  stage_name: string | null
  progress: number | null
  delayed: boolean
  blocked_reason: string | null
  retainer_status: RetainerStatus | null
}

export type ProjectPage = {
  project: Project
  client: { id: string; name: string }
  members: { user_id: string; name: string; level: Level; job: string | null; added_at: string }[]
  contacts: { id: string; name: string; title: string | null; organisation: string | null; email: string | null; phone: string | null }[]
  workstreams: ProjectPageWorkstream[]
}

type WsRow = {
  id: string
  project_id: string
  category: Category
  kind: WorkstreamKind
  stage_id: string | null
  due_on: string | null
  done_on: string | null
  blocked_reason: string | null
  retainer_status: RetainerStatus | null
  archived_at: string | null
}
type StageRow = { id: string; workstream_id: string; name: string; sort: number; skipped: number }
type MsRow = MilestoneDates & { workstream_id: string }

const ids = (list: string[]) => list.join(',')

/** Each unarchived Workstream of these Projects with its Stages and Milestones, ready for the roll-ups. A Retainer's
 * current Stage is its latest Cycle's. */
async function workstreamsOf(projectIds: string[]) {
  if (projectIds.length === 0) return { ws: [] as WsRow[], stages: [] as StageRow[], milestones: [] as MsRow[] }
  const ws = await all<WsRow>(
    `SELECT w.id, w.project_id, w.category, w.kind,
            CASE WHEN w.kind = 'retainer'
                 THEN (SELECT c.stage_id FROM cycles c WHERE c.workstream_id = w.id ORDER BY c.month DESC LIMIT 1)
                 ELSE w.stage_id END AS stage_id,
            w.due_on, w.done_on, w.blocked_reason, w.retainer_status, w.archived_at
       FROM workstreams w
      WHERE w.project_id = ANY(string_to_array(?, ',')) AND w.archived_at IS NULL
      ORDER BY w.sort, w.created_at`,
    ids(projectIds),
  )
  const wsIds = ids(ws.map((w) => w.id))
  if (ws.length === 0) return { ws, stages: [], milestones: [] }
  const stages = await all<StageRow>(
    `SELECT id, workstream_id, name, sort, skipped FROM workstream_stages WHERE workstream_id = ANY(string_to_array(?, ','))`,
    wsIds,
  )
  const milestones = await all<MsRow>(
    `SELECT workstream_id, due_on, done_on, archived_at FROM milestones WHERE workstream_id = ANY(string_to_array(?, ','))`,
    wsIds,
  )
  return { ws, stages, milestones }
}

/** The roll-up for one Project: its progress, Delayed flag and how many Workstreams are Blocked. */
function rollUp(
  p: { status: ProjectStatus; due_on: string | null },
  ws: WsRow[],
  stages: StageRow[],
  milestones: MsRow[],
  on: string,
) {
  const items = ws.map((w) => ({
    w,
    stages: stages.filter((s) => s.workstream_id === w.id),
    milestones: milestones.filter((m) => m.workstream_id === w.id),
  }))
  return {
    progress: projectProgress(items.map((i) => workstreamProgress(w2(i.w), i.stages))),
    delayed: projectDelayed(p, items.map((i) => ({ workstream: i.w, milestones: i.milestones })), on),
    blocked: ws.filter((w) => w.blocked_reason !== null).length,
    items,
  }
}
const w2 = (w: WsRow) => ({ kind: w.kind, done_on: w.done_on, stage_id: w.stage_id })

export type ListFilter = { status?: ProjectStatus; clientId?: string; archived?: boolean; q?: string }

/** The Projects `viewer` may see, newest code first. Archived ones are left out unless `archived` is true. */
export async function listProjects(viewer: User, filter: ListFilter = {}, on = today()): Promise<ProjectRow[]> {
  const scope = projectScope(viewer)
  const where = [scope.sql]
  const params: (string | number)[] = [...scope.params]
  if (!filter.archived) where.push('p.archived_at IS NULL')
  if (filter.status) {
    where.push('p.status = ?')
    params.push(filter.status)
  }
  if (filter.clientId) {
    where.push('p.client_id = ?')
    params.push(filter.clientId)
  }
  const q = filter.q?.trim()
  if (q) {
    where.push(`(p.name ILIKE ? OR p.code ILIKE ? OR c.name ILIKE ?)`)
    const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
    params.push(like, like, like)
  }
  const rows = await all<Omit<ProjectRow, 'progress' | 'delayed' | 'blocked' | 'categories'>>(
    `SELECT p.id, p.code, p.name, p.client_id, c.name AS client_name, p.status, p.priority, u.name AS owner_name,
            p.start_on, p.due_on, p.status_changed_on, p.status_note, p.archived_at
       FROM projects p
       JOIN clients c ON c.id = p.client_id
       LEFT JOIN users u ON u.id = p.owner_id
      WHERE ${where.join(' AND ')}
      ORDER BY p.code DESC`,
    ...params,
  )
  const { ws, stages, milestones } = await workstreamsOf(rows.map((r) => r.id))
  return rows.map((r) => {
    const mine = ws.filter((w) => w.project_id === r.id)
    const roll = rollUp(r, mine, stages, milestones, on)
    return { ...r, progress: roll.progress, delayed: roll.delayed, blocked: roll.blocked, categories: mine.map((w) => w.category) }
  })
}

/** One Project by its code, with its Client, members, Contacts and Workstreams; null when missing or hidden. */
export async function projectPage(viewer: User, code: string, on = today()): Promise<ProjectPage | null> {
  const scope = projectScope(viewer)
  const hit = await get<{ id: string }>(`SELECT p.id FROM projects p WHERE p.code = ? AND ${scope.sql}`, code, ...scope.params)
  if (!hit) return null
  const found = await projectFor(hit.id, viewer)
  if (!found) return null
  const project = found.row
  const client = await get<{ id: string; name: string }>('SELECT id, name FROM clients WHERE id = ?', project.client_id)
  if (!client) return null
  const members = await all<ProjectPage['members'][number]>(
    `SELECT m.user_id, u.name, u.level, u.job, m.added_at FROM project_members m JOIN users u ON u.id = m.user_id
      WHERE m.project_id = ? ORDER BY m.added_at, u.name`,
    project.id,
  )
  const contacts = await all<ProjectPage['contacts'][number]>(
    `SELECT c.id, c.name, c.title, c.organisation, c.email, c.phone FROM project_contacts pc JOIN contacts c ON c.id = pc.contact_id
      WHERE pc.project_id = ? ORDER BY c.is_primary DESC, c.name`,
    project.id,
  )
  const { ws, stages, milestones } = await workstreamsOf([project.id])
  const roll = rollUp(project, ws, stages, milestones, on)
  const workstreams = roll.items.map((i) => ({
    id: i.w.id,
    category: i.w.category,
    kind: i.w.kind,
    stage_name: i.stages.find((s) => s.id === i.w.stage_id)?.name ?? null,
    progress: workstreamProgress(w2(i.w), i.stages),
    delayed: workstreamDelayed(i.w, i.milestones, on),
    blocked_reason: i.w.blocked_reason,
    retainer_status: i.w.retainer_status,
  }))
  return { project, client, members, contacts, workstreams }
}

/** The next code for the year of `on`: SD-26-001, SD-26-002 ... One statement, so two callers never get the same one. */
export async function nextProjectCode(on = today()): Promise<string> {
  const yy = on.slice(2, 4)
  const row = await get<{ n: number }>(
    `INSERT INTO counters (key, n) VALUES (?, 1) ON CONFLICT (key) DO UPDATE SET n = counters.n + 1 RETURNING n`,
    `project-${yy}`,
  )
  return `SD-${yy}-${String(row?.n ?? 1).padStart(3, '0')}`
}

const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s))
const OptDay = z.preprocess((v) => (v === '' ? null : v), Day.nullable().optional())
const OptText = (max: number) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(max).nullable().optional())
const BAD_DATE = 'Write the date as day, month and year.'

const CreateInput = z.object({
  clientId: z.string().min(1),
  enquiryId: z.string().min(1),
  name: z.string().trim().min(1, 'Give the Project a name.').max(200, 'Keep the name under 200 characters.'),
  ownerId: z.string().min(1).nullable().optional(),
  startOn: OptDay,
  dueOn: OptDay,
  priority: z.enum(PRIORITIES).optional(),
  brief: OptText(5000),
})
export type CreateProjectInput = z.input<typeof CreateInput>

/** Whether this person may be a Project's member or owner: an active Admin, Manager or Member. */
async function canWork(userId: string): Promise<boolean> {
  const u = await get<{ level: string; active: number }>('SELECT level, active FROM users WHERE id = ?', userId)
  return !!u && u.active === 1 && u.level !== 'client'
}

async function addRow(projectId: string, userId: string, byId: string): Promise<boolean> {
  const { changes } = await run(
    'INSERT INTO project_members (project_id, user_id, added_by, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    projectId,
    userId,
    byId,
    now(),
  )
  return changes > 0
}

const nameOf = async (userId: string | null): Promise<string | null> =>
  userId ? ((await get<{ name: string }>('SELECT name FROM users WHERE id = ?', userId))?.name ?? null) : null

/** Makes a Project from a Won Enquiry. The Enquiry must belong to the Client and have no Project yet. Safe to call
 * inside the caller's tx(). */
export async function createProject(actor: User, input: CreateProjectInput, on = today()): Promise<Result<{ id: string; code: string }>> {
  if (!can(actor, 'project.create')) return { ok: false, error: NOT_ALLOWED }
  const parsed = CreateInput.safeParse(input)
  if (!parsed.success) {
    const bad = parsed.error.issues[0]
    return { ok: false, error: bad.path[0] === 'startOn' || bad.path[0] === 'dueOn' ? BAD_DATE : bad.message === 'Invalid input' ? 'Check the Project details.' : bad.message }
  }
  const v = parsed.data
  const made = await tx(async (): Promise<Result<{ id: string; code: string; owner: string | null }>> => {
    const enquiry = await get<{ client_id: string }>('SELECT client_id FROM enquiries WHERE id = ?', v.enquiryId)
    if (!enquiry || enquiry.client_id !== v.clientId) return { ok: false, error: NOT_FOUND }
    if (await get('SELECT 1 AS one FROM projects WHERE enquiry_id = ?', v.enquiryId)) return { ok: false, error: 'That Enquiry already has a Project.' }
    if (v.ownerId && !(await canWork(v.ownerId))) return { ok: false, error: 'Choose an active Admin, Manager or Member as the owner.' }
    const id = newId()
    const code = await nextProjectCode(on)
    await run(
      `INSERT INTO projects (id, client_id, enquiry_id, code, name, priority, brief, owner_id, start_on, due_on, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, v.clientId, v.enquiryId, code, v.name, v.priority ?? 'normal', v.brief ?? null, v.ownerId ?? null,
      v.startOn ?? null, v.dueOn ?? null, actor.id, now(),
    )
    if (v.ownerId) await addRow(id, v.ownerId, actor.id)
    return { ok: true, data: { id, code, owner: v.ownerId ?? null } }
  })
  if (!made.ok) return made
  if (made.data.owner) await addedToProject(made.data.id, made.data.owner, actor.id)
  return { ok: true, data: { id: made.data.id, code: made.data.code } }
}

const UpdateInput = z
  .object({
    name: z.string().trim().min(1, 'Give the Project a name.').max(200, 'Keep the name under 200 characters.'),
    brief: OptText(5000),
    objectives: OptText(5000),
    scope: OptText(5000),
    assumptions: OptText(5000),
    priority: z.enum(PRIORITIES),
    start_on: OptDay,
    due_on: OptDay,
    owner_id: z.string().min(1).nullable(),
  })
  .partial()
  .strict()
export type ProjectFields = z.input<typeof UpdateInput>

/** Changes a Project's name, text, priority, dates or owner. Each changed date and a changed owner are recorded. A new
 * owner becomes a member. */
export async function updateProject(actor: User, id: string, fields: ProjectFields): Promise<Result> {
  if (!can(actor, 'project.edit')) return { ok: false, error: NOT_ALLOWED }
  const parsed = UpdateInput.safeParse(fields)
  if (!parsed.success) {
    const bad = parsed.error.issues[0]
    const key = String(bad.path[0] ?? '')
    return { ok: false, error: key === 'start_on' || key === 'due_on' ? BAD_DATE : bad.message === 'Invalid input' ? 'Check the Project details.' : bad.message }
  }
  const v = parsed.data
  const found = await projectFor(id, actor)
  if (!found) return { ok: false, error: NOT_FOUND }
  const was = found.row
  if (v.owner_id && !(await canWork(v.owner_id))) return { ok: false, error: 'Choose an active Admin, Manager or Member as the owner.' }
  const sets: string[] = []
  const params: (string | number | null)[] = []
  for (const key of ['name', 'brief', 'objectives', 'scope', 'assumptions', 'priority', 'start_on', 'due_on', 'owner_id'] as const) {
    if (v[key] === undefined) continue
    sets.push(`${key} = ?`)
    params.push(v[key] ?? null)
  }
  if (sets.length === 0) return { ok: true, data: null }
  const newOwner = v.owner_id && v.owner_id !== was.owner_id ? v.owner_id : null
  await tx(async () => {
    await run(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`, ...params, id)
    if (newOwner) await addRow(id, newOwner, actor.id)
  })
  const subject = { type: 'project', id } as const
  const base = { subject, projectId: id, clientId: was.client_id }
  if (v.start_on !== undefined) await record(actor, { ...base, kind: 'dates', what: 'Changed the start date', from: was.start_on, to: v.start_on ?? null })
  if (v.due_on !== undefined) await record(actor, { ...base, kind: 'dates', what: 'Changed the due date', from: was.due_on, to: v.due_on ?? null })
  if (v.owner_id !== undefined) {
    await record(actor, { ...base, kind: 'assignment', what: 'Changed the owner', from: await nameOf(was.owner_id), to: await nameOf(v.owner_id ?? null) })
  }
  if (newOwner) await addedToProject(id, newOwner, actor.id)
  return { ok: true, data: null }
}

/** Sets Active, Paused, Completed or Cancelled by hand (any to any) with an optional note; stamps the day. */
export async function setProjectStatus(actor: User, id: string, status: ProjectStatus, note?: string | null, on = today()): Promise<Result> {
  if (!can(actor, 'project.edit')) return { ok: false, error: NOT_ALLOWED }
  if (!(PROJECT_STATUSES as readonly string[]).includes(status)) return { ok: false, error: 'Choose Active, Paused, Completed or Cancelled.' }
  const text = typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : null
  const found = await projectFor(id, actor)
  if (!found) return { ok: false, error: NOT_FOUND }
  await run('UPDATE projects SET status = ?, status_changed_on = ?, status_note = ? WHERE id = ?', status, on, text, id)
  await record(actor, {
    kind: 'status',
    what: 'Changed the Project status',
    subject: { type: 'project', id },
    from: PROJECT_STATUSES_LABEL[found.row.status],
    to: PROJECT_STATUSES_LABEL[status],
    detail: text,
    projectId: id,
    clientId: found.row.client_id,
  })
  return { ok: true, data: null }
}

/** Puts a person on a Project. Adding someone already on it changes nothing. */
export async function addMember(actor: User, projectId: string, userId: string): Promise<Result> {
  if (!can(actor, 'project.edit')) return { ok: false, error: NOT_ALLOWED }
  const found = await projectFor(projectId, actor)
  if (!found) return { ok: false, error: NOT_FOUND }
  if (!(await canWork(userId))) return { ok: false, error: 'Choose an active Admin, Manager or Member.' }
  const added = await addRow(projectId, userId, actor.id)
  if (added) {
    await record(actor, {
      kind: 'assignment',
      what: 'Added a member',
      subject: { type: 'project', id: projectId },
      from: null,
      to: await nameOf(userId),
      projectId,
      clientId: found.row.client_id,
    })
    await addedToProject(projectId, userId, actor.id)
  }
  return { ok: true, data: null }
}

/** Takes a person off a Project, unless they still have open tasks on it. */
export async function removeMember(actor: User, projectId: string, userId: string): Promise<Result> {
  if (!can(actor, 'project.edit')) return { ok: false, error: NOT_ALLOWED }
  const found = await projectFor(projectId, actor)
  if (!found) return { ok: false, error: NOT_FOUND }
  const open = await get(
    `SELECT 1 AS one FROM tasks WHERE project_id = ? AND assignee_id = ? AND state <> 'done' AND archived_at IS NULL LIMIT 1`,
    projectId,
    userId,
  )
  if (open) return { ok: false, error: 'They still have open tasks on this project.' }
  const { changes } = await run('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', projectId, userId)
  if (changes === 0) return { ok: false, error: NOT_FOUND }
  await record(actor, {
    kind: 'assignment',
    what: 'Removed a member',
    subject: { type: 'project', id: projectId },
    from: await nameOf(userId),
    to: null,
    projectId,
    clientId: found.row.client_id,
  })
  return { ok: true, data: null }
}

/** Sets which of the Client's Contacts the Project involves (replaces the list). */
export async function setProjectContacts(actor: User, projectId: string, contactIds: string[]): Promise<Result> {
  if (!can(actor, 'project.edit')) return { ok: false, error: NOT_ALLOWED }
  const found = await projectFor(projectId, actor)
  if (!found) return { ok: false, error: NOT_FOUND }
  const wanted = [...new Set(contactIds)]
  if (wanted.length > 0) {
    const own = await all<{ id: string }>(
      `SELECT id FROM contacts WHERE client_id = ? AND archived_at IS NULL AND id = ANY(string_to_array(?, ','))`,
      found.row.client_id,
      ids(wanted),
    )
    if (own.length !== wanted.length) return { ok: false, error: 'Choose only this Client’s Contacts.' }
  }
  await tx(async () => {
    await run('DELETE FROM project_contacts WHERE project_id = ?', projectId)
    for (const c of wanted) await run('INSERT INTO project_contacts (project_id, contact_id) VALUES (?, ?)', projectId, c)
  })
  return { ok: true, data: null }
}

async function setArchived(actor: User, id: string, archive: boolean): Promise<Result> {
  if (!can(actor, 'project.edit')) return { ok: false, error: NOT_ALLOWED }
  const found = await projectFor(id, actor)
  if (!found) return { ok: false, error: NOT_FOUND }
  if ((found.row.archived_at !== null) === archive) return { ok: true, data: null }
  await run('UPDATE projects SET archived_at = ? WHERE id = ?', archive ? now() : null, id)
  await record(actor, {
    kind: 'status',
    what: archive ? 'Archived the Project' : 'Restored the Project',
    subject: { type: 'project', id },
    from: archive ? 'Shown' : 'Archived',
    to: archive ? 'Archived' : 'Shown',
    projectId: id,
    clientId: found.row.client_id,
  })
  return { ok: true, data: null }
}

export const archiveProject = (actor: User, id: string): Promise<Result> => setArchived(actor, id, true)
export const restoreProject = (actor: User, id: string): Promise<Result> => setArchived(actor, id, false)
