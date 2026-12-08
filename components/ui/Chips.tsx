// The chips every screen draws, with the words from lib/domain.ts and the classes from ./chipClass.ts. No hooks, so a
// server page and a client component can both use them.
//   <DeliverableStateChip state={d.state} />   <PriorityChip priority="urgent" />   <DelayedChip days={2} />
// `style` is for placement only (the Tasks board puts a chip at the row's end: style={{ marginLeft: 'auto' }}).
import type { CSSProperties } from 'react'
import {
  CLIENT_STATUSES_LABEL,
  DELIVERABLE_STATES_LABEL,
  ENQUIRY_STAGES_LABEL,
  PRIORITIES_LABEL,
  PROJECT_STATUSES_LABEL,
  RETAINER_STATUSES_LABEL,
  TASK_STATES_LABEL,
  WORKSTREAM_KINDS_LABEL,
  type ClientStatus,
  type DeliverableState,
  type EnquiryStage,
  type Priority,
  type ProjectStatus,
  type RetainerStatus,
  type TaskState,
  type WorkstreamKind,
} from '@/lib/domain'
import { fmtShort } from '@/lib/format'
import {
  clientStatusChipClass,
  delayedLabel,
  enquiryChipClass,
  kindChipClass,
  priorityChipClass,
  projectPriorityLabel,
  projectStatusChipClass,
  retainerChipClass,
  stateChipClass,
  taskStateChipClass,
} from './chipClass'

type Place = { style?: CSSProperties }

/** Not started, In progress, … Approved (gold), Delivered (gold). */
export function DeliverableStateChip({ state, style }: { state: DeliverableState } & Place) {
  return <span className={stateChipClass(state)} style={style}>{DELIVERABLE_STATES_LABEL[state]}</span>
}

/** To do, In progress, In review, Done. */
export function TaskStateChip({ state, style }: { state: TaskState } & Place) {
  return <span className={taskStateChipClass(state)} style={style}>{TASK_STATES_LABEL[state]}</span>
}

/** Urgent (solid), High, Normal, Low. */
export function PriorityChip({ priority, style }: { priority: Priority } & Place) {
  return <span className={priorityChipClass(priority)} style={style}>{PRIORITIES_LABEL[priority]}</span>
}

/** A Project's priority, in the Projects list and the Project's header: nothing for Normal. */
export function ProjectPriorityChip({ priority, style }: { priority: Priority } & Place) {
  const label = projectPriorityLabel(priority)
  return label ? <span className={priorityChipClass(priority)} style={style}>{label}</span> : null
}

/** New (solid), Discovery, Proposal sent, Won (gold), Lost. With `on` ('YYYY-MM-DD'): 'Won 28 Nov', 'Lost 20 Nov'. */
export function EnquiryStageChip({ stage, on, style }: { stage: EnquiryStage; on?: string | null } & Place) {
  const when = on ? fmtShort(on) : ''
  return <span className={enquiryChipClass(stage)} style={style}>{when ? `${ENQUIRY_STAGES_LABEL[stage]} ${when}` : ENQUIRY_STAGES_LABEL[stage]}</span>
}

/** Active, Paused, Completed, Cancelled. */
export function ProjectStatusChip({ status, style }: { status: ProjectStatus } & Place) {
  return <span className={projectStatusChipClass(status)} style={style}>{PROJECT_STATUSES_LABEL[status]}</span>
}

/** Prospect, Active, Past. */
export function ClientStatusChip({ status, style }: { status: ClientStatus } & Place) {
  return <span className={clientStatusChipClass(status)} style={style}>{CLIENT_STATUSES_LABEL[status]}</span>
}

/** Running, Paused, Ended. */
export function RetainerStatusChip({ status, style }: { status: RetainerStatus } & Place) {
  return <span className={retainerChipClass(status)} style={style}>{RETAINER_STATUSES_LABEL[status]}</span>
}

/** Fixed-scope, Retainer. */
export function KindChip({ kind, style }: { kind: WorkstreamKind } & Place) {
  return <span className={kindChipClass(kind)} style={style}>{WORKSTREAM_KINDS_LABEL[kind]}</span>
}

/** Lateness, the one red chip: 'Delayed 2 days', 'Delayed 1 day', 'Delayed'. `label` replaces the words ('1 Deliverable delayed'). */
export function DelayedChip({ days, label, style }: { days?: number | null; label?: string } & Place) {
  return <span className="chip risk" style={style}>{label ?? delayedLabel(days)}</span>
}

/** A Blocked Workstream (a plain chip, never red). */
export function BlockedChip({ style }: Place) {
  return <span className="chip" style={style}>Blocked</span>
}

/** A Deliverable past its agreed Revision rounds (a plain chip, never red). `label`: '1 Out of scope'. */
export function OutOfScopeChip({ label, style }: { label?: string } & Place) {
  return <span className="chip" style={style}>{label ?? 'Out of scope'}</span>
}
