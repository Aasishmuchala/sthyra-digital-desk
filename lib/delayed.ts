// Delayed: a date has passed without the thing being finished. Worked out from dates, never stored (GLOSSARY.md).
// All pure; `on` is a day, 'YYYY-MM-DD'. A date equal to `on` is not Delayed. Dates are text, so they compare as text.
import type { DeliverableState, ProjectStatus, WorkstreamKind } from './domain'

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
