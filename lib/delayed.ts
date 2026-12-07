// Delayed: a date has passed without the thing being finished. Worked out from dates, never stored (GLOSSARY.md).
// All pure; `on` is a day, 'YYYY-MM-DD'. A date equal to `on` is not Delayed. Dates are text, so they compare as text.
import type { DeliverableState, ProjectStatus, WorkstreamKind } from './domain'
import { daysBetween } from './format'

export type MilestoneDates = { archived_at: string | null; done_on: string | null; due_on: string | null }
export type DeliverableDates = { archived_at: string | null; due_on: string | null; state: DeliverableState }
export type WorkstreamDates = { archived_at: string | null; kind: WorkstreamKind; due_on: string | null; done_on: string | null }
export type ProjectDates = { status: ProjectStatus; due_on: string | null }

const passed = (due: string | null | undefined, on: string): boolean => !!due && due < on

/** A dated, unfinished Milestone whose day has passed. */
export function milestoneDelayed(m: MilestoneDates, on: string): boolean {
  return !m.archived_at && !m.done_on && passed(m.due_on, on)
}

/** A dated Deliverable that is not yet delivered and whose day has passed. */
export function deliverableDelayed(d: DeliverableDates, on: string): boolean {
  return !d.archived_at && d.state !== 'delivered' && passed(d.due_on, on)
}

/** A Fixed-scope Workstream past its date and not done, or any of its Milestones Delayed. */
export function workstreamDelayed(w: WorkstreamDates, milestones: MilestoneDates[], on: string): boolean {
  if (w.archived_at) return false
  if (w.kind === 'fixed' && !w.done_on && passed(w.due_on, on)) return true
  return milestones.some((m) => milestoneDelayed(m, on))
}

/** An Active or Paused Project past its date, or with a Delayed Workstream. */
export function projectDelayed(
  p: ProjectDates,
  workstreams: { workstream: WorkstreamDates; milestones: MilestoneDates[] }[],
  on: string,
): boolean {
  if (p.status !== 'active' && p.status !== 'paused') return false
  return passed(p.due_on, on) || workstreams.some((w) => workstreamDelayed(w.workstream, w.milestones, on))
}

/** Why a line reads late and since when. `name` is the Milestone's or the Deliverable's; null for the Workstream's own date. */
export type Late = { days: number; was_due_on: string; what: 'milestone' | 'workstream' | 'deliverable'; name: string | null }

/**
 * What is late on a Workstream's line, for a list that shows "Delayed 4 days" with the reason under it: the earliest
 * day that passed among its Delayed Milestones, its own date (Fixed-scope, not done) and the Delayed Deliverables
 * given. Null when nothing is late. On the same day a Milestone comes before the Workstream's own date, which comes
 * before a Deliverable; two of a kind go by name. Pass no Deliverables to ask only whether the Workstream itself is
 * Delayed (the same answer as `workstreamDelayed`).
 */
export function workstreamLate(
  w: WorkstreamDates,
  milestones: (MilestoneDates & { name: string })[],
  deliverables: (DeliverableDates & { name: string })[],
  on: string,
): Late | null {
  if (w.archived_at) return null
  const found: (Omit<Late, 'days'> & { rank: number })[] = []
  for (const m of milestones) if (milestoneDelayed(m, on)) found.push({ was_due_on: m.due_on!, what: 'milestone', name: m.name, rank: 0 })
  if (w.kind === 'fixed' && !w.done_on && passed(w.due_on, on)) found.push({ was_due_on: w.due_on!, what: 'workstream', name: null, rank: 1 })
  for (const d of deliverables) if (deliverableDelayed(d, on)) found.push({ was_due_on: d.due_on!, what: 'deliverable', name: d.name, rank: 2 })
  if (found.length === 0) return null
  found.sort((a, b) => a.was_due_on.localeCompare(b.was_due_on) || a.rank - b.rank || (a.name ?? '').localeCompare(b.name ?? ''))
  const first = found[0]
  return { days: daysBetween(first.was_due_on, on), was_due_on: first.was_due_on, what: first.what, name: first.name }
}
