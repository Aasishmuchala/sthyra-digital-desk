// The dashboard: one read that answers "what needs me today" for the viewer's Level. Every number comes from the
// Projects the viewer may see (projectScope), unarchived, and only Projects still Active or Paused count as live work.
// A task counts when it is top-level or has an assignee; an unassigned subtask shows only inside its parent.
// No money is read here. Delayed is worked out from dates (lib/delayed.ts); open and overdue per person come from
// workload() in lib/team.ts, so there is one definition of each.
//   const d = await dashboardFor(viewer)       d.tasks.overdue, d.deliverables.withClient, d.workload (null for a Member)
import { all } from '@/lib/db'
import { can, projectScope } from '@/lib/access'
import { deliverableDelayed, workstreamDelayed, type MilestoneDates, type WorkstreamDates } from '@/lib/delayed'
import type { DeliverableState, EnquiryStage, Priority } from '@/lib/domain'
import { addDays, today } from '@/lib/format'
import { listProjects } from '@/lib/projects'
import { recentActivity, type ActivityRow } from '@/lib/activity'
import { workload } from '@/lib/team'
import type { User } from '@/lib/types'

export type DashTask = {
  id: string
  title: string
  project_code: string
  project_name: string
  due_on: string | null
  priority: Priority
  assignee_name: string | null
}
export type DashDeliverable = {
  id: string
  name: string
  project_code: string
  project_name: string
  state: DeliverableState
  due_on: string | null
}
export type DashMilestone = {
  id: string
  name: string
  project_code: string
  project_name: string
  due_on: string
  delayed: boolean
}
export type Dashboard = {
  projects: { active: number; upcoming: number; completed: number; delayed: number }
  attention: { delayedWorkstreams: number; blockedWorkstreams: number; delayedDeliverables: number; outOfScope: number }
  tasks: { dueToday: DashTask[]; overdue: DashTask[]; upcoming: DashTask[] }
  deliverables: { internalReview: DashDeliverable[]; withClient: DashDeliverable[] }
  milestones: DashMilestone[]
  /** The first day of next month, when a running Retainer is in scope and that day is within 14 days. */
  nextCycleOn: string | null
  enquiries: { open: { id: string; title: string; client_name: string; stage: EnquiryStage; received_on: string }[] } | null
  newClients: { id: string; name: string; first_project_on: string }[] | null
  workload: { user_id: string; name: string; open: number; overdue: number }[] | null
  activity: ActivityRow[]
}

const COUNTED = '(t.parent_id IS NULL OR t.assignee_id IS NOT NULL)'
/** On a live Project (unarchived, Active or Paused) and an unarchived Workstream; `p` and `w` are the aliases. */
const LIVE = `p.archived_at IS NULL AND p.status IN ('active', 'paused') AND w.archived_at IS NULL`

function emptyDashboard(): Dashboard {
  return {
    projects: { active: 0, upcoming: 0, completed: 0, delayed: 0 },
    attention: { delayedWorkstreams: 0, blockedWorkstreams: 0, delayedDeliverables: 0, outOfScope: 0 },
    tasks: { dueToday: [], overdue: [], upcoming: [] },
    deliverables: { internalReview: [], withClient: [] },
    milestones: [],
    nextCycleOn: null,
    enquiries: null,
    newClients: null,
    workload: null,
    activity: [],
  }
}

/** The first day of the month after `on`. */
function nextMonthStart(on: string): string {
  const [y, m] = on.split('-').map(Number)
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
}

export async function dashboardFor(viewer: User, on = today()): Promise<Dashboard> {
  if (!can(viewer, 'dashboard.view')) return emptyDashboard()
  const wide = viewer.level === 'admin' || viewer.level === 'manager'
  const scope = projectScope(viewer)
  const soon = addDays(on, 14)

  // Projects.
  const list = await listProjects(viewer, {}, on)
  const since = addDays(on, -30)
  const projects = {
    active: list.filter((p) => p.status === 'active').length,
    upcoming: list.filter((p) => p.status === 'active' && !!p.start_on && p.start_on > on).length,
    completed: list.filter((p) => p.status === 'completed' && !!p.status_changed_on && p.status_changed_on >= since && p.status_changed_on <= on).length,
    delayed: list.filter((p) => p.delayed).length,
  }

  // Workstreams, Milestones and Deliverables on live Projects.
  const ws = await all<WorkstreamDates & { id: string; blocked_reason: string | null; retainer_status: string | null }>(
    `SELECT w.id, w.kind, w.due_on, w.done_on, w.blocked_reason, w.retainer_status, w.archived_at
       FROM workstreams w JOIN projects p ON p.id = w.project_id
      WHERE ${scope.sql} AND ${LIVE}`,
    ...scope.params,
  )
  const ms = await all<MilestoneDates & { id: string; workstream_id: string; name: string; code: string; project_name: string }>(
    `SELECT m.id, m.workstream_id, m.name, m.due_on, m.done_on, m.archived_at, p.code, p.name AS project_name
       FROM milestones m JOIN workstreams w ON w.id = m.workstream_id JOIN projects p ON p.id = w.project_id
      WHERE ${scope.sql} AND ${LIVE} AND m.archived_at IS NULL`,
    ...scope.params,
  )
  const dl = await all<{
    id: string; name: string; state: DeliverableState; due_on: string | null; rounds_agreed: number; rounds_used: number
    archived_at: string | null; code: string; project_name: string
  }>(
    `SELECT d.id, d.name, d.state, d.due_on, d.rounds_agreed, d.rounds_used, d.archived_at, p.code, p.name AS project_name
       FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id
      WHERE ${scope.sql} AND ${LIVE} AND d.archived_at IS NULL
      ORDER BY d.due_on IS NULL, d.due_on, d.name, d.id`,
    ...scope.params,
  )
  const attention = {
    delayedWorkstreams: ws.filter((w) => workstreamDelayed(w, ms.filter((m) => m.workstream_id === w.id), on)).length,
    blockedWorkstreams: ws.filter((w) => w.blocked_reason !== null).length,
    delayedDeliverables: dl.filter((d) => deliverableDelayed(d, on)).length,
    outOfScope: dl.filter((d) => d.rounds_used > d.rounds_agreed).length,
  }
  const deliverable = (d: (typeof dl)[number]): DashDeliverable => ({
    id: d.id, name: d.name, project_code: d.code, project_name: d.project_name, state: d.state, due_on: d.due_on,
  })
  const deliverables = {
    internalReview: dl.filter((d) => d.state === 'internal_review').map(deliverable),
    withClient: dl.filter((d) => d.state === 'with_client').map(deliverable),
  }
  const milestones = ms
    .filter((m) => !!m.due_on && !m.done_on && m.due_on <= soon)
    .sort((a, b) => a.due_on!.localeCompare(b.due_on!) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((m) => ({ id: m.id, name: m.name, project_code: m.code, project_name: m.project_name, due_on: m.due_on!, delayed: m.due_on! < on }))

  const nextStart = nextMonthStart(on)
  const nextCycleOn = nextStart <= soon && ws.some((w) => w.kind === 'retainer' && w.retainer_status === 'running') ? nextStart : null

  // Tasks: a Member's own; everything in scope for Admin and Manager.
  const rows = await all<DashTask>(
    `SELECT t.id, t.title, p.code AS project_code, p.name AS project_name, t.due_on, t.priority, u.name AS assignee_name
       FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
       LEFT JOIN users u ON u.id = t.assignee_id
      WHERE ${scope.sql} AND ${LIVE} AND t.archived_at IS NULL AND t.state != 'done' AND ${COUNTED}
        AND t.due_on IS NOT NULL AND t.due_on <= ?${wide ? '' : ' AND t.assignee_id = ?'}
      ORDER BY t.due_on, t.title, t.id`,
    ...scope.params,
    addDays(on, 7),
    ...(wide ? [] : [viewer.id]),
  )
  const tasks = {
    dueToday: rows.filter((t) => t.due_on === on),
    overdue: rows.filter((t) => t.due_on! < on),
    upcoming: rows.filter((t) => t.due_on! > on),
  }

  // Only Admin and Manager.
  const enquiries = can(viewer, 'enquiry.view')
    ? {
        open: await all<{ id: string; title: string; client_name: string; stage: EnquiryStage; received_on: string }>(
          `SELECT e.id, e.title, c.name AS client_name, e.stage, e.received_on
             FROM enquiries e JOIN clients c ON c.id = e.client_id
            WHERE e.archived_at IS NULL AND e.stage IN ('new', 'discovery', 'proposal_sent')
            ORDER BY e.received_on DESC, e.created_at DESC, e.id`,
        ),
      }
    : null
  const newClients = can(viewer, 'client.view')
    ? await all<{ id: string; name: string; first_project_on: string }>(
        `SELECT c.id, c.name, MIN(p.created_at) AS first_project_on
           FROM clients c JOIN projects p ON p.client_id = c.id AND p.archived_at IS NULL
          WHERE c.archived_at IS NULL
          GROUP BY c.id, c.name
         HAVING MIN(p.created_at) >= ? AND MIN(p.created_at) < ?
          ORDER BY MIN(p.created_at) DESC, c.id`,
        since,
        addDays(on, 1),
      )
    : null
  const people = wide ? await workload(viewer, undefined, on) : null

  return {
    projects,
    attention,
    tasks,
    deliverables,
    milestones,
    nextCycleOn,
    enquiries,
    newClients,
    workload: people ? people.map((w) => ({ user_id: w.user.id, name: w.user.name, open: w.open, overdue: w.overdue })) : null,
    activity: await recentActivity(viewer, { limit: 12 }),
  }
}
