// The calendar: task, Milestone and Deliverable dates of one month, read-only, limited to the Projects the viewer may
// see; across all Projects only the Active and Paused ones (a Completed or Cancelled one only when asked for by code). A task counts when it is top-level or has an assignee. A task links to its panel; a Milestone and a Deliverable
// link to their Workstream's section of the Project page (#ws-<category>).
//   const cal = await calendarMonth(viewer, '2027-03', { projectCode: 'SD-26-001' })
import { all } from '@/lib/db'
import { can, projectScope } from '@/lib/access'
import { deliverableDelayed, milestoneDelayed } from '@/lib/delayed'
import type { Category, DeliverableState } from '@/lib/domain'
import { addDays, today } from '@/lib/format'
import type { User } from '@/lib/types'

export type CalendarItem = {
  kind: 'task' | 'milestone' | 'deliverable'
  id: string
  title: string
  project_code: string
  href: string
  done: boolean
  delayed: boolean
}
export type CalendarDay = { date: string; items: CalendarItem[] }
export type CalendarMonth = { month: string; days: CalendarDay[] }

const COUNTED = '(t.parent_id IS NULL OR t.assignee_id IS NOT NULL)'
const ORDER: Record<CalendarItem['kind'], number> = { milestone: 0, deliverable: 1, task: 2 }

/** `month` is 'YYYY-MM'; anything else means the current India month. `on` is today, for the Delayed flag. */
export async function calendarMonth(
  viewer: User,
  month: string,
  opts: { projectCode?: string } = {},
  on = today(),
): Promise<CalendarMonth> {
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '') ? month : on.slice(0, 7)
  const first = `${ym}-01`
  const [y, m] = ym.split('-').map(Number)
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const last = addDays(first, count - 1)
  const days: CalendarDay[] = Array.from({ length: count }, (_, i) => ({ date: addDays(first, i), items: [] }))
  if (!can(viewer, 'calendar.view')) return { month: ym, days }

  const scope = projectScope(viewer)
  // All Projects: the Active and Paused ones, as Tasks and the Dashboard list them. One Project asked for by its code:
  // whatever its status.
  const which = opts.projectCode ? ' AND p.code = ?' : " AND p.status IN ('active', 'paused')"
  const where = `${scope.sql} AND p.archived_at IS NULL AND w.archived_at IS NULL${which}`
  const params = [...scope.params, ...(opts.projectCode ? [opts.projectCode] : []), first, last]
  const put = (date: string, item: CalendarItem) => days.find((d) => d.date === date)?.items.push(item)

  const tasks = await all<{ id: string; title: string; code: string; due_on: string; state: string }>(
    `SELECT t.id, t.title, p.code, t.due_on, t.state
       FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
      WHERE ${where} AND t.archived_at IS NULL AND ${COUNTED} AND t.due_on BETWEEN ? AND ?`,
    ...params,
  )
  for (const t of tasks) {
    const done = t.state === 'done'
    put(t.due_on, { kind: 'task', id: t.id, title: t.title, project_code: t.code, href: `/tasks?t=${t.id}`, done, delayed: !done && t.due_on < on })
  }

  const milestones = await all<{ id: string; name: string; code: string; category: Category; due_on: string; done_on: string | null }>(
    `SELECT m.id, m.name, p.code, w.category, m.due_on, m.done_on
       FROM milestones m JOIN workstreams w ON w.id = m.workstream_id JOIN projects p ON p.id = w.project_id
      WHERE ${where} AND m.archived_at IS NULL AND m.due_on BETWEEN ? AND ?`,
    ...params,
  )
  for (const m of milestones) {
    put(m.due_on, {
      kind: 'milestone',
      id: m.id,
      title: m.name,
      project_code: m.code,
      href: `/projects/${m.code}#ws-${m.category}`,
      done: m.done_on !== null,
      delayed: milestoneDelayed({ archived_at: null, done_on: m.done_on, due_on: m.due_on }, on),
    })
  }

  const deliverables = await all<{ id: string; name: string; code: string; category: Category; due_on: string; state: DeliverableState }>(
    `SELECT d.id, d.name, p.code, w.category, d.due_on, d.state
       FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id
      WHERE ${where} AND d.archived_at IS NULL AND d.due_on BETWEEN ? AND ?`,
    ...params,
  )
  for (const d of deliverables) {
    put(d.due_on, {
      kind: 'deliverable',
      id: d.id,
      title: d.name,
      project_code: d.code,
      href: `/projects/${d.code}?d=${d.id}#ws-${d.category}`,
      done: d.state === 'delivered',
      delayed: deliverableDelayed({ archived_at: null, due_on: d.due_on, state: d.state }, on),
    })
  }

  for (const day of days) day.items.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
  return { month: ym, days }
}
