// The plain data the Workstream sections draw, worked out on the server by ./load.ts from the reads. Props to the
// client parts are cut from these and carry only what they draw: no database row goes to the browser whole.
import type { Category, DeliverableState, RetainerStatus, WorkstreamKind } from '@/lib/domain'
import type { Late } from '@/lib/delayed'

/** A Stage with what happens in it and when it is finished, copied from its Template (null when not written). */
export type StageView = { id: string; name: string; skipped: boolean; what_happens: string | null; finished_when: string | null }

/** A Workstream "Add link" may point at, with the Deliverables it may name. */
export type LinkTarget = { id: string; name: string; deliverables: { id: string; name: string }[] }

export type LinkView = { id: string; title: string; host: string; url: string; where: string | null; mine: boolean }

export type DeliverableView = {
  id: string
  name: string
  /** Its notes (from the Template, or written by hand); null when none. */
  description: string | null
  state: DeliverableState
  /** The states the viewer may move it to (lib/deliverables.ts `allowed_states`); empty: no control. */
  allowed: DeliverableState[]
  rounds_used: number
  rounds_agreed: number
  out_of_scope: boolean
  /** Days past its date, when Delayed; null when not. */
  late_days: number | null
  due_on: string | null
  owner_id: string | null
  owner_name: string | null
  stage_id: string | null
  review_for: string | null
  /** The India day it entered its state. */
  since_on: string | null
  approved_on: string | null
  delivered_on: string | null
  recurring: boolean
  next_task: { title: string; due_on: string } | null
  link: { title: string; host: string; url: string } | null
  archived: boolean
}

export type MilestoneView = { id: string; name: string; due_on: string | null; done_on: string | null; late: boolean }

export type CycleView = {
  id: string
  month: string
  stage_name: string | null
  starts_on: string
  ends_on: string
  current: boolean
  deliverables_total: number
  deliverables_delivered: number
}

export type HistoryView = {
  id: string
  name: string
  description: string | null
  events: { id: string; at: string; who: string | null; from: DeliverableState | null; to: DeliverableState; round: number | null; note: string | null }[]
}

export type SectionView = {
  id: string
  index: number
  category: Category
  kind: WorkstreamKind
  stages: StageView[]
  /** The Stage the strip marks: a Fixed-scope Workstream's, or the viewed Cycle's. */
  currentStageId: string | null
  currentStageName: string | null
  /** When the current Stage of a Fixed-scope Workstream started. */
  since_on: string | null
  /** 'Stage 3 of 6', 'last Stage', ''. */
  place: string
  /** The move control: 'next' (setStage to `nextStageId`), 'finish' (finishWorkstream at the last Stage), 'cycle'
   *  (setCycleStage to `nextStageId`), or null (no move: an earlier Cycle, a Cycle at its last Stage, a finished one). */
  move: 'next' | 'finish' | 'cycle' | null
  nextStageId: string | null
  done_on: string | null
  blocked_reason: string | null
  blocked_on: string | null
  blocked_by_name: string | null
  retainer_status: RetainerStatus | null
  retainer_ended_on: string | null
  start_on: string | null
  due_on: string | null
  lead_id: string | null
  late: Late | null
  late_deliverables: number
  out_of_scope: number
  milestones: MilestoneView[]
  deliverables: DeliverableView[]
  /** Its open tasks. `hidden` when the Project is archived: the task reads leave it out, so there is nothing to count. */
  tasks: { open: number; overdue: number; in_review: number; href: string; hidden: boolean }
  /** A Retainer's Cycles, newest first; the one viewed; and the Cycle the job makes next: next month's, or this month's
   *  when it is missing (`this_month`). `project_is` says why the nightly job skips the Project: 'archived', else its
   *  status label when it is not Active ('Paused'), else null. */
  cycles: CycleView[]
  viewed: CycleView | null
  /** A Retainer's current Cycle and its Stage, for "Make current" in the Stages dialog; null on a Fixed-scope one. */
  current_cycle: { id: string; stage_id: string | null } | null
  next_cycle: { month: string; this_month: boolean; made_on: string; made: boolean; project_is: string | null } | null
  /** Every Deliverable approved or delivered and the last Stage reached (or finished): drawn as the mock-up's short panel. */
  settled: boolean
  history: HistoryView | null
}

/** What the viewer may do, worked out with can() in the page. */
export type Powers = { staff: boolean; addLink: boolean }

export type Person = { id: string; name: string }
