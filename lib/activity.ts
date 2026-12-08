// The activity feed: what changed on the Projects a viewer may see. Admin sees every row; a Manager the six audited
// kinds; a Member only the changes on their own Projects that concern the work (never `value`, never `other`).
// A task's own history (taskHistory) is read by whoever may open the task, whatever the rows' kind.
//   const rows = await recentActivity(viewer, { projectId, kind: 'stage', limit: 12 })
//   const history = await taskHistory(taskId)
import { all } from '@/lib/db'
import { can, projectScope } from '@/lib/access'
import { AUDIT_KINDS, CATEGORIES_LABEL, type AuditKind, type Category } from '@/lib/domain'
import type { User } from '@/lib/types'

export type ActivityRow = {
  id: string
  at: string
  user_name: string | null
  what: string
  detail: string | null
  kind: AuditKind
  project_id: string | null
  project_code: string | null
  project_name: string | null
  /** The Project's Client; for a row with no Project, the Client the row itself names. */
  client_id: string | null
  client_name: string | null
  subject_type: string | null
  subject_id: string | null
  /** What the row is about, while it exists: a Deliverable's or Milestone's name, a task's or Enquiry's title, a
   * Workstream's Category; null for any other subject. */
  subject_name: string | null
  old_value: string | null
  new_value: string | null
}

export type ActivityFilter = {
  projectId?: string
  clientId?: string
  kind?: AuditKind
  limit?: number
  /** Leave out the housekeeping rows: kind `other` with no subject (sign-ins, account and people changes, task and
   * note upkeep), and a task's state move (kind `other`, the task its subject, for the task's own history). The
   * Dashboard's feed asks for this; /settings/activity shows every row. */
  withoutHousekeeping?: boolean
}

const AUDITED = AUDIT_KINDS.filter((k) => k !== 'other')
const MEMBER_KINDS: readonly AuditKind[] = ['stage', 'status', 'deliverable_state', 'assignment', 'dates']

const COLUMNS = `a.id, a.at, a.user_name, a.what, a.detail, a.kind, a.project_id, p.code AS project_code, p.name AS project_name,
            COALESCE(p.client_id, a.client_id) AS client_id, c.name AS client_name,
            a.subject_type, a.subject_id, COALESCE(sd.name, sm.name, st.title, se.title) AS subject_name, sw.category AS subject_category,
            a.old_value, a.new_value`
const FROM = `activity a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN clients c ON c.id = COALESCE(p.client_id, a.client_id)
       LEFT JOIN deliverables sd ON a.subject_type = 'deliverable' AND sd.id = a.subject_id
       LEFT JOIN milestones sm ON a.subject_type = 'milestone' AND sm.id = a.subject_id
       LEFT JOIN tasks st ON a.subject_type = 'task' AND st.id = a.subject_id
       LEFT JOIN enquiries se ON a.subject_type = 'enquiry' AND se.id = a.subject_id
       LEFT JOIN workstreams sw ON a.subject_type = 'workstream' AND sw.id = a.subject_id`

type Selected = ActivityRow & { subject_category: Category | null }

/** A Workstream is named by its Category label. */
function named({ subject_category, ...row }: Selected): ActivityRow {
  return subject_category ? { ...row, subject_name: CATEGORIES_LABEL[subject_category] ?? null } : row
}

/** The rows `viewer` may see as SQL conditions; null when they may see none. A feed leaves out the rows of an archived
 * Project for everyone but Admin; `archivedToo` keeps them, for the read that asks for one Project by its id. */
function visible(viewer: User, archivedToo = false): { where: string[]; params: (string | number)[] } | null {
  if (!viewer || viewer.active !== 1) return null
  if (viewer.level === 'admin') return { where: ['TRUE'], params: [] }
  if (viewer.level === 'manager') {
    const where = [`a.kind IN (${AUDITED.map(() => '?').join(', ')})`]
    if (!archivedToo) where.push('(a.project_id IS NULL OR p.archived_at IS NULL)')
    return { where, params: [...AUDITED] }
  }
  if (viewer.level === 'member') {
    const scope = projectScope(viewer)
    // A Member may not see Enquiries: not even the row that marked one Won on their Project.
    const where = [`a.kind IN (${MEMBER_KINDS.map(() => '?').join(', ')})`, 'p.id IS NOT NULL', "a.subject_type IS DISTINCT FROM 'enquiry'"]
    if (!archivedToo) where.push('p.archived_at IS NULL')
    where.push(scope.sql)
    return { where, params: [...MEMBER_KINDS, ...scope.params] }
  }
  return null
}

/**
 * Newest first. In a feed, rows on an archived Project are left out for everyone but Admin. Asked for one Project by
 * `projectId` (the Project's own page, which still opens once it is archived), its rows are answered to whoever may
 * see that Project: the same kinds as ever, so a Member still gets no `value` and no `other` row.
 */
export async function recentActivity(viewer: User, filter: ActivityFilter = {}): Promise<ActivityRow[]> {
  const seen = visible(viewer, !!filter.projectId)
  if (!seen) return []
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 30) || 30, 1), 200)
  const where = seen.where
  const params = seen.params
  if (filter.projectId) {
    where.push('a.project_id = ?')
    params.push(filter.projectId)
  }
  if (filter.clientId) {
    where.push('(p.client_id = ? OR a.client_id = ?)')
    params.push(filter.clientId, filter.clientId)
  }
  if (filter.kind) {
    where.push('a.kind = ?')
    params.push(filter.kind)
  }
  if (filter.withoutHousekeeping) where.push("(a.kind <> 'other' OR (a.subject_type IS NOT NULL AND a.subject_type <> 'task'))")
  const rows = await all<Selected>(
    `SELECT ${COLUMNS}
       FROM ${FROM}
      WHERE ${where.join(' AND ')}
      ORDER BY a.at DESC, a.id DESC
      LIMIT ${limit}`,
    ...params,
  )
  return rows.map(named)
}

/**
 * One task's own history: the rows whose subject is the task (assignments, dates, state moves), newest first, at most
 * 30. No Level filter: taskDetail asks only after it has found the task for its viewer, and whoever may open a task
 * reads its history.
 */
export async function taskHistory(taskId: string): Promise<ActivityRow[]> {
  const rows = await all<Selected>(
    `SELECT ${COLUMNS}
       FROM ${FROM}
      WHERE a.subject_type = 'task' AND a.subject_id = ?
      ORDER BY a.at DESC, a.id DESC
      LIMIT 30`,
    taskId,
  )
  return rows.map(named)
}

/** The newest change for each Client asked about, by the same rule as `recentActivity`, in one query. Empty without `client.view`. */
export async function lastChangeByClient(viewer: User, clientIds: string[]): Promise<Map<string, ActivityRow>> {
  const out = new Map<string, ActivityRow>()
  const seen = visible(viewer)
  if (!seen || !can(viewer, 'client.view') || clientIds.length === 0) return out
  const rows = await all<Selected & { asked: string }>(
    `SELECT DISTINCT ON (k.cid) k.cid AS asked, ${COLUMNS}
       FROM ${FROM}
       JOIN unnest(string_to_array(?, ',')) AS k(cid) ON (p.client_id = k.cid OR a.client_id = k.cid)
      WHERE ${seen.where.join(' AND ')}
      ORDER BY k.cid, a.at DESC, a.id DESC`,
    clientIds.join(','),
    ...seen.params,
  )
  for (const { asked, ...row } of rows) out.set(asked, named(row))
  return out
}
