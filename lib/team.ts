// Team: the directory and each person's workload. Reads only; a viewer gets back only what they may see.
import { all } from '@/lib/db'
import { can, projectScope } from '@/lib/access'
import { addDays, today } from '@/lib/format'
import type { Department, Level, Priority, TaskState } from '@/lib/domain'
import type { User } from '@/lib/types'

export type Person = {
  id: string
  name: string
  job: string | null
  level: Level
  departments: Department[]
  email: string
  phone: string | null
  /** Codes of the Active Projects the person is on; for a Member viewer only the Projects they share with the person. */
  projects: string[]
  /** Codes of the Active Projects this person manages (is the Manager of); for a Member viewer only Projects the viewer is on. */
  manages: string[]
  /** True while the person has never signed in and still has an unused invite. */
  pending: boolean
  invited_on: string | null
}

type PersonRow = Omit<Person, 'departments' | 'projects' | 'manages' | 'pending' | 'invited_on'> & {
  last_sign_in_at: string | null
  invited_at: string | null
  has_open_invite: boolean
}

/** Active Admins, Managers and Members, by name. Every internal Level may see it. */
export async function directory(viewer: User): Promise<Person[]> {
  if (!can(viewer, 'team.directory')) return []
  const people = await all<PersonRow>(
    `SELECT u.id, u.name, u.job, u.level, u.email, u.phone, u.last_sign_in_at,
            (SELECT MAX(t.created_at) FROM reset_tokens t WHERE t.user_id = u.id AND t.kind = 'invite') AS invited_at,
            EXISTS (SELECT 1 FROM reset_tokens t WHERE t.user_id = u.id AND t.kind = 'invite' AND t.used_at IS NULL) AS has_open_invite
       FROM users u WHERE u.active = 1 AND u.level IN ('admin', 'manager', 'member') ORDER BY LOWER(u.name), u.id`,
  )
  const departments = await all<{ user_id: string; department: Department }>('SELECT user_id, department FROM user_departments')
  const everyone = viewer.level === 'admin' || viewer.level === 'manager'
  const links = await all<{ user_id: string; code: string }>(
    `SELECT m.user_id, p.code FROM project_members m JOIN projects p ON p.id = m.project_id
      WHERE p.archived_at IS NULL AND p.status = 'active'
        ${everyone ? '' : 'AND m.project_id IN (SELECT project_id FROM project_members WHERE user_id = ?)'}
      ORDER BY p.code`,
    ...(everyone ? [] : [viewer.id]),
  )
  const managed = await all<{ owner_id: string; code: string }>(
    `SELECT p.owner_id, p.code FROM projects p
      WHERE p.archived_at IS NULL AND p.status = 'active' AND p.owner_id IS NOT NULL
        ${everyone ? '' : 'AND p.id IN (SELECT project_id FROM project_members WHERE user_id = ?)'}
      ORDER BY p.code`,
    ...(everyone ? [] : [viewer.id]),
  )
  return people.map((u) => ({
    id: u.id,
    name: u.name,
    job: u.job,
    level: u.level,
    departments: departments.filter((d) => d.user_id === u.id).map((d) => d.department),
    email: u.email,
    phone: u.phone,
    projects: links.filter((l) => l.user_id === u.id).map((l) => l.code),
    manages: managed.filter((l) => l.owner_id === u.id).map((l) => l.code),
    pending: !u.last_sign_in_at && !!u.has_open_invite,
    invited_on: u.invited_at ? u.invited_at.slice(0, 10) : null,
  }))
}

export type WorkloadTask = {
  id: string
  title: string
  project_code: string
  project_name: string
  due_on: string | null
  state: TaskState
  priority: Priority
}
export type Workload = {
  user: { id: string; name: string; job: string | null; level: Level }
  open: number
  overdue: number
  dueThisWeek: number
  tasks: WorkloadTask[]
}

/**
 * Open tasks per person (unarchived, not Done, on unarchived Projects that are Active or Paused). An Admin or Manager
 * sees everyone or the one asked for; a Member sees only themselves, and asking for someone else answers [].
 */
export async function workload(viewer: User, userId?: string, on = today()): Promise<Workload[]> {
  if (!can(viewer, 'team.workload', { self: !userId || userId === viewer.id })) return []
  const wanted = viewer.level === 'member' ? viewer.id : userId
  const people = await all<Workload['user']>(
    `SELECT id, name, job, level FROM users
      WHERE active = 1 AND level IN ('admin', 'manager', 'member') ${wanted ? 'AND id = ?' : ''} ORDER BY LOWER(name), id`,
    ...(wanted ? [wanted] : []),
  )
  if (!people.length) return []
  // Only tasks the viewer may see, as listTasks: Projects in their scope, unarchived Workstreams.
  const scope = projectScope(viewer)
  const rows = await all<WorkloadTask & { assignee_id: string }>(
    `SELECT t.id, t.title, t.assignee_id, p.code AS project_code, p.name AS project_name, t.due_on, t.state, t.priority
       FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
      WHERE t.archived_at IS NULL AND t.state != 'done' AND p.archived_at IS NULL AND p.status IN ('active', 'paused')
        AND w.archived_at IS NULL AND ${scope.sql}
        AND t.assignee_id IN (${people.map(() => '?').join(', ')})
      ORDER BY t.due_on IS NULL, t.due_on, t.title, t.id`,
    ...scope.params,
    ...people.map((u) => u.id),
  )
  const weekEnd = addDays(on, 6)
  return people.map((user) => {
    const tasks = rows.filter((r) => r.assignee_id === user.id).map(({ assignee_id: _a, ...t }) => t)
    return {
      user,
      open: tasks.length,
      overdue: tasks.filter((t) => t.due_on !== null && t.due_on < on).length,
      dueThisWeek: tasks.filter((t) => t.due_on !== null && t.due_on >= on && t.due_on <= weekEnd).length,
      tasks,
    }
  })
}
