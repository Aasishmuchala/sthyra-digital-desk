// The dashboard: one read that answers "what needs me today" for the viewer's Level. Every number comes from the
// Projects the viewer may see (projectScope), unarchived, and only Projects still Active or Paused count as live work.
// A task counts when it is top-level or has an assignee; an unassigned subtask shows only inside its parent.
// No money is read here. Delayed is worked out from dates (lib/delayed.ts); open and overdue per person come from
// workload() in lib/team.ts, so there is one definition of each.
//   const d = await dashboardFor(viewer)       d.tasks.overdue, d.deliverables.withClient, d.workload (null for a Member)
import { all, get } from '@/lib/db'
import { can, projectScope } from '@/lib/access'
import { CURRENT_CYCLE_ORDER, cycleMonthOf } from '@/lib/cycle-rule'
import { deliverableDelayed, workstreamLate, type MilestoneDates, type WorkstreamDates } from '@/lib/delayed'
import { CATEGORIES, DEPARTMENTS, type Category, type DeliverableState, type Department, type EnquiryStage, type Priority } from '@/lib/domain'
import { addDays, dayOf, daysBetween, today } from '@/lib/format'
import { listProjects } from '@/lib/projects'
import { nextCycleMadeOn, nextMonth } from '@/lib/retainers'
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
  category: Category
}
export type DashDeliverable = {
  id: string
  name: string
  project_code: string
  project_name: string
  state: DeliverableState
  due_on: string | null
  client_name: string
  category: Category
  /** The Retainer month ('YYYY-MM') of its Cycle. */
  cycle_month: string | null
  rounds_used: number
  rounds_agreed: number
  /** The India day it came into this state. */
  since_on: string | null
  owner_name: string | null
  /** The Project's Manager: who looks at it in Internal review. */
  review_for: string | null
}
export type DashMilestone = {
  id: string
  name: string
  project_code: string
  project_name: string
  due_on: string
  delayed: boolean
  client_name: string
  category: Category
}
/** One line of "Needs attention". `id` is the Workstream's for the two Workstream kinds, the Deliverable's for the others. */
export type AttentionRow = {
  kind: 'workstream_delayed' | 'workstream_blocked' | 'deliverable_delayed' | 'out_of_scope'
  id: string
  workstream_id: string
  category: Category
  name: string | null
  stage_name: string | null
  state: DeliverableState | null
  client_name: string
  project_code: string
  project_name: string
  was_due_on: string | null
  days_late: number | null
  milestone_name: string | null
  blocked_reason: string | null
  blocked_at: string | null
  rounds_used: number | null
  rounds_agreed: number | null
  owner_name: string | null
  open_tasks: number
}
export type Dashboard = {
  projects: { active: number; upcoming: number; completed: number; delayed: number }
  attention: {
    delayedWorkstreams: number
    blockedWorkstreams: number
    delayedDeliverables: number
    outOfScope: number
    rows: AttentionRow[]
  }
  tasks: { dueToday: DashTask[]; overdue: DashTask[]; upcoming: DashTask[] }
  deliverables: { internalReview: DashDeliverable[]; withClient: DashDeliverable[] }
  milestones: DashMilestone[]
  /**
   * Next month's Cycles: `made_on` is the day the job makes them (nextCycleMadeOn), `month` the month after the month
   * of `on`, `retainers` how many unarchived, running Retainers in scope on unarchived Active Projects have a Cycle and
   * none yet for `month`. Null when that is none, or when `made_on` is not from `on` to 14 days on.
   */
  nextCycle: { made_on: string; month: string; retainers: number } | null
  enquiries: {
    open: { id: string; title: string; client_id: string; client_name: string; stage: EnquiryStage; received_on: string; categories: Category[] }[]
    lastWon: { client_name: string; title: string; decided_on: string } | null
  } | null
  newClients: { id: string; name: string; first_project_on: string }[] | null
  workload: { user_id: string; name: string; open: number; overdue: number; departments: Department[]; job: string | null }[] | null
  activity: ActivityRow[]
}

const COUNTED = '(t.parent_id IS NULL OR t.assignee_id IS NOT NULL)'
/** On a live Project (unarchived, Active or Paused) and an unarchived Workstream; `p` and `w` are the aliases. */
const LIVE = `p.archived_at IS NULL AND p.status IN ('active', 'paused') AND w.archived_at IS NULL`

function emptyDashboard(): Dashboard {
  return {
    projects: { active: 0, upcoming: 0, completed: 0, delayed: 0 },
    attention: { delayedWorkstreams: 0, blockedWorkstreams: 0, delayedDeliverables: 0, outOfScope: 0, rows: [] },
    tasks: { dueToday: [], overdue: [], upcoming: [] },
    deliverables: { internalReview: [], withClient: [] },
    milestones: [],
    nextCycle: null,
    enquiries: null,
    newClients: null,
    workload: null,
    activity: [],
  }
}

/** Open Enquiries with their Categories (in CATEGORIES order, as listEnquiries gives them), and the newest Won one. */
async function openEnquiries(): Promise<NonNullable<Dashboard['enquiries']>> {
  const open = await all<{ id: string; title: string; client_id: string; client_name: string; stage: EnquiryStage; received_on: string }>(
    `SELECT e.id, e.title, e.client_id, c.name AS client_name, e.stage, e.received_on
       FROM enquiries e JOIN clients c ON c.id = e.client_id
      WHERE e.archived_at IS NULL AND e.stage IN ('new', 'discovery', 'proposal_sent')
      ORDER BY e.received_on DESC, e.created_at DESC, e.id`,
  )
  const cats = open.length
    ? await all<{ enquiry_id: string; category: Category }>(
        "SELECT enquiry_id, category FROM enquiry_categories WHERE enquiry_id = ANY(string_to_array(?, ','))",
        open.map((e) => e.id).join(','),
      )
    : []
  const won = await get<{ client_name: string; title: string; decided_on: string }>(
    `SELECT c.name AS client_name, e.title, COALESCE(e.decided_on, e.received_on) AS decided_on
       FROM enquiries e JOIN clients c ON c.id = e.client_id
      WHERE e.archived_at IS NULL AND e.stage = 'won'
      ORDER BY COALESCE(e.decided_on, e.received_on) DESC, e.created_at DESC, e.id LIMIT 1`,
  )
  return {
    open: open.map((e) => ({ ...e, categories: CATEGORIES.filter((c) => cats.some((x) => x.enquiry_id === e.id && x.category === c)) })),
    lastWon: won ?? null,
  }
}

/** Everyone's open and overdue counts, most open first then by name, with their Departments and job. */
async function workloadRows(viewer: User, on: string): Promise<NonNullable<Dashboard['workload']>> {
  const people = await workload(viewer, undefined, on)
  const deps = people.length
    ? await all<{ user_id: string; department: Department }>(
        "SELECT user_id, department FROM user_departments WHERE user_id = ANY(string_to_array(?, ','))",
        people.map((w) => w.user.id).join(','),
      )
    : []
  return people
    .map((w) => ({
      user_id: w.user.id, name: w.user.name, open: w.open, overdue: w.overdue, job: w.user.job,
      departments: DEPARTMENTS.filter((d) => deps.some((x) => x.user_id === w.user.id && x.department === d)),
    }))
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name))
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

  // Workstreams, Milestones and Deliverables on live Projects. A Retainer's Stage is its current Cycle's
  // (lib/cycle-rule.ts); its Deliverables are all of them, whichever Cycle, so nothing waiting or late is hidden.
  const ws = await all<
    WorkstreamDates & {
      id: string; category: Category; blocked_reason: string | null; blocked_at: string | null; retainer_status: string | null
      stage_name: string | null; lead_name: string | null; manager_name: string | null
      client_name: string; code: string; project_name: string
    }
  >(
    `SELECT w.id, w.category, w.kind, w.due_on, w.done_on, w.blocked_reason, w.blocked_at, w.retainer_status, w.archived_at,
            s.name AS stage_name, l.name AS lead_name, mg.name AS manager_name, c.name AS client_name,
            p.code, p.name AS project_name
       FROM workstreams w JOIN projects p ON p.id = w.project_id JOIN clients c ON c.id = p.client_id
       LEFT JOIN users l ON l.id = w.lead_id
       LEFT JOIN users mg ON mg.id = p.owner_id
       LEFT JOIN LATERAL (SELECT c.stage_id FROM cycles c WHERE c.workstream_id = w.id
                           ORDER BY ${CURRENT_CYCLE_ORDER} LIMIT 1) cc ON w.kind = 'retainer'
       LEFT JOIN workstream_stages s ON s.id = CASE WHEN w.kind = 'retainer' THEN cc.stage_id ELSE w.stage_id END
      WHERE ${scope.sql} AND ${LIVE}`,
    cycleMonthOf(on),
    ...scope.params,
  )
  const ms = await all<
    MilestoneDates & { id: string; workstream_id: string; name: string; code: string; project_name: string; client_name: string; category: Category }
  >(
    `SELECT m.id, m.workstream_id, m.name, m.due_on, m.done_on, m.archived_at, p.code, p.name AS project_name,
            c.name AS client_name, w.category
       FROM milestones m JOIN workstreams w ON w.id = m.workstream_id JOIN projects p ON p.id = w.project_id
       JOIN clients c ON c.id = p.client_id
      WHERE ${scope.sql} AND ${LIVE} AND m.archived_at IS NULL`,
    ...scope.params,
  )
  const dl = await all<{
    id: string; name: string; state: DeliverableState; due_on: string | null; rounds_agreed: number; rounds_used: number
    archived_at: string | null; code: string; project_name: string; workstream_id: string; category: Category; client_name: string
    cycle_month: string | null; state_changed_at: string | null; owner_name: string | null; lead_name: string | null; manager_name: string | null
  }>(
    `SELECT d.id, d.name, d.state, d.due_on, d.rounds_agreed, d.rounds_used, d.archived_at, d.workstream_id, d.state_changed_at,
            p.code, p.name AS project_name, w.category, c.name AS client_name, cy.month AS cycle_month,
            o.name AS owner_name, l.name AS lead_name, mg.name AS manager_name
       FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id
       JOIN clients c ON c.id = p.client_id
       LEFT JOIN cycles cy ON cy.id = d.cycle_id
       LEFT JOIN users o ON o.id = d.owner_id
       LEFT JOIN users l ON l.id = w.lead_id
       LEFT JOIN users mg ON mg.id = p.owner_id
      WHERE ${scope.sql} AND ${LIVE} AND d.archived_at IS NULL
      ORDER BY d.due_on IS NULL, d.due_on, d.name, d.id`,
    ...scope.params,
  )
  // Open tasks (top-level or assigned) per Workstream and per Deliverable, in one query.
  const open = await all<{ workstream_id: string; deliverable_id: string | null }>(
    `SELECT t.workstream_id, t.deliverable_id
       FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
      WHERE ${scope.sql} AND ${LIVE} AND t.archived_at IS NULL AND t.state != 'done' AND ${COUNTED}`,
    ...scope.params,
  )
  const openByWs = new Map<string, number>()
  const openByDl = new Map<string, number>()
  for (const t of open) {
    openByWs.set(t.workstream_id, (openByWs.get(t.workstream_id) ?? 0) + 1)
    if (t.deliverable_id) openByDl.set(t.deliverable_id, (openByDl.get(t.deliverable_id) ?? 0) + 1)
  }

  const blank = { was_due_on: null, days_late: null, milestone_name: null, blocked_reason: null, blocked_at: null, rounds_used: null, rounds_agreed: null }
  const byWs: AttentionRow[] = []
  const wsLate: { row: AttentionRow; days: number }[] = []
  for (const w of ws) {
    const base = {
      ...blank, id: w.id, workstream_id: w.id, category: w.category, name: null, stage_name: w.stage_name, state: null,
      client_name: w.client_name, project_code: w.code, project_name: w.project_name,
      owner_name: w.lead_name ?? w.manager_name, open_tasks: openByWs.get(w.id) ?? 0,
    }
    const late = workstreamLate(w, ms.filter((m) => m.workstream_id === w.id), [], on)
    if (late) {
      wsLate.push({
        days: late.days,
        row: { ...base, kind: 'workstream_delayed', was_due_on: late.was_due_on, days_late: late.days, milestone_name: late.what === 'milestone' ? late.name : null },
      })
    }
    if (w.blocked_reason !== null) byWs.push({ ...base, kind: 'workstream_blocked', blocked_reason: w.blocked_reason, blocked_at: w.blocked_at })
  }
  const dlRow = (d: (typeof dl)[number], kind: 'deliverable_delayed' | 'out_of_scope'): AttentionRow => {
    const w = ws.find((x) => x.id === d.workstream_id)
    return {
      ...blank, kind, id: d.id, workstream_id: d.workstream_id, category: d.category, name: d.name, stage_name: w?.stage_name ?? null,
      state: d.state, client_name: d.client_name, project_code: d.code, project_name: d.project_name,
      rounds_used: d.rounds_used, rounds_agreed: d.rounds_agreed,
      owner_name: d.owner_name ?? d.lead_name ?? d.manager_name, open_tasks: openByDl.get(d.id) ?? 0,
    }
  }
  const byCode = (a: AttentionRow, b: AttentionRow) => a.project_code.localeCompare(b.project_code)
  const delayedDl = dl.filter((d) => deliverableDelayed(d, on)).map((d) => ({
    days: daysBetween(d.due_on!, on),
    row: { ...dlRow(d, 'deliverable_delayed'), was_due_on: d.due_on, days_late: daysBetween(d.due_on!, on) },
  }))
  const attRows: AttentionRow[] = [
    ...wsLate.sort((a, b) => b.days - a.days || byCode(a.row, b.row)).map((x) => x.row),
    ...byWs.sort((a, b) => (a.blocked_at ?? '').localeCompare(b.blocked_at ?? '') || byCode(a, b)),
    ...delayedDl.sort((a, b) => b.days - a.days || byCode(a.row, b.row) || (a.row.name ?? '').localeCompare(b.row.name ?? '')).map((x) => x.row),
    ...dl.filter((d) => d.rounds_used > d.rounds_agreed && d.state !== 'delivered').map((d) => dlRow(d, 'out_of_scope'))
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '') || byCode(a, b)),
  ]
  const attention = {
    delayedWorkstreams: wsLate.length,
    blockedWorkstreams: byWs.length,
    delayedDeliverables: delayedDl.length,
    outOfScope: attRows.filter((r) => r.kind === 'out_of_scope').length,
    rows: attRows,
  }
  const deliverable = (d: (typeof dl)[number]): DashDeliverable => ({
    id: d.id, name: d.name, project_code: d.code, project_name: d.project_name, state: d.state, due_on: d.due_on,
    client_name: d.client_name, category: d.category, cycle_month: d.cycle_month, rounds_used: d.rounds_used, rounds_agreed: d.rounds_agreed,
    since_on: d.state_changed_at ? dayOf(d.state_changed_at) : null, owner_name: d.owner_name, review_for: d.manager_name,
  })
  const longestIn = (a: DashDeliverable, b: DashDeliverable) =>
    (a.since_on === null ? 1 : 0) - (b.since_on === null ? 1 : 0) || (a.since_on ?? '').localeCompare(b.since_on ?? '') || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
  const deliverables = {
    internalReview: dl.filter((d) => d.state === 'internal_review').map(deliverable).sort(longestIn),
    withClient: dl.filter((d) => d.state === 'with_client').map(deliverable).sort(longestIn),
  }
  const milestones = ms
    .filter((m) => !!m.due_on && !m.done_on && m.due_on <= soon)
    .sort((a, b) => a.due_on!.localeCompare(b.due_on!) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((m) => ({
      id: m.id, name: m.name, project_code: m.code, project_name: m.project_name, due_on: m.due_on!, delayed: m.due_on! < on,
      client_name: m.client_name, category: m.category,
    }))

  // Next month's Cycles: the Retainers the job will make one for (lib/jobs/cycles.ts picks the same ones; it never makes
  // a month at or before a Retainer's latest Cycle, so one that already has next month or later is left out).
  const madeOn = nextCycleMadeOn(on)
  const month = nextMonth(cycleMonthOf(on))
  const waiting = madeOn >= on && madeOn <= soon
    ? ((await get<{ n: number }>(
        `SELECT count(*)::int AS n FROM workstreams w JOIN projects p ON p.id = w.project_id
          WHERE ${scope.sql} AND p.archived_at IS NULL AND p.status = 'active' AND w.archived_at IS NULL
            AND w.kind = 'retainer' AND w.retainer_status = 'running'
            AND EXISTS (SELECT 1 FROM cycles c WHERE c.workstream_id = w.id)
            AND NOT EXISTS (SELECT 1 FROM cycles c WHERE c.workstream_id = w.id AND c.month >= ?)`,
        ...scope.params,
        month,
      ))?.n ?? 0)
    : 0
  const nextCycle = waiting > 0 ? { made_on: madeOn, month, retainers: waiting } : null

  // Tasks: a Member's own; everything in scope for Admin and Manager.
  const rows = await all<DashTask>(
    `SELECT t.id, t.title, p.code AS project_code, p.name AS project_name, t.due_on, t.priority, u.name AS assignee_name, w.category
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
  const enquiries = can(viewer, 'enquiry.view') ? await openEnquiries() : null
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
  const people = wide ? await workloadRows(viewer, on) : null

  return {
    projects,
    attention,
    tasks,
    deliverables,
    milestones,
    nextCycle,
    enquiries,
    newClients,
    workload: people,
    activity: await recentActivity(viewer, { limit: 6, withoutHousekeeping: true }),
  }
}
