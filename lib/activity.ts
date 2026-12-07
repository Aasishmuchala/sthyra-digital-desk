// The activity feed: what changed on the Projects a viewer may see. Admin sees every row; a Manager the six audited
// kinds; a Member only the changes on their own Projects that concern the work (never `value`, never `other`).
//   const rows = await recentActivity(viewer, { projectId, kind: 'stage', limit: 12 })
import { all } from '@/lib/db'
import { projectScope } from '@/lib/access'
import { AUDIT_KINDS, type AuditKind } from '@/lib/domain'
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
  subject_type: string | null
  subject_id: string | null
  old_value: string | null
  new_value: string | null
}

export type ActivityFilter = { projectId?: string; kind?: AuditKind; limit?: number }

const AUDITED = AUDIT_KINDS.filter((k) => k !== 'other')
const MEMBER_KINDS: readonly AuditKind[] = ['stage', 'status', 'deliverable_state', 'assignment', 'dates']

/** Newest first. Rows on an archived Project are left out for everyone but Admin. */
export async function recentActivity(viewer: User, filter: ActivityFilter = {}): Promise<ActivityRow[]> {
  if (!viewer || viewer.active !== 1) return []
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 30) || 30, 1), 200)
  const where: string[] = []
  const params: (string | number)[] = []
  if (viewer.level === 'admin') {
    where.push('TRUE')
  } else if (viewer.level === 'manager') {
    where.push(`a.kind IN (${AUDITED.map(() => '?').join(', ')})`, '(a.project_id IS NULL OR p.archived_at IS NULL)')
    params.push(...AUDITED)
  } else if (viewer.level === 'member') {
    const scope = projectScope(viewer)
    where.push(`a.kind IN (${MEMBER_KINDS.map(() => '?').join(', ')})`, 'p.id IS NOT NULL', 'p.archived_at IS NULL', scope.sql)
    params.push(...MEMBER_KINDS, ...scope.params)
  } else {
    return []
  }
  if (filter.projectId) {
    where.push('a.project_id = ?')
    params.push(filter.projectId)
  }
  if (filter.kind) {
    where.push('a.kind = ?')
    params.push(filter.kind)
  }
  return all<ActivityRow>(
    `SELECT a.id, a.at, a.user_name, a.what, a.detail, a.kind, a.project_id, p.code AS project_code,
            a.subject_type, a.subject_id, a.old_value, a.new_value
       FROM activity a LEFT JOIN projects p ON p.id = a.project_id
      WHERE ${where.join(' AND ')}
      ORDER BY a.at DESC, a.id DESC
      LIMIT ${limit}`,
    ...params,
  )
}
