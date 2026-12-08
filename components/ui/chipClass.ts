// Which chip class each state, priority and status wears, as the approved mock-ups draw them. Pure: no React, so
// a test, a server page and a client component can all use it. ./Chips.tsx renders the chips themselves (this file is not
// called chips.ts: on a Mac's disk chips.ts and Chips.tsx are one name, and TypeScript would drop one of them).
//   <span className={stateChipClass('approved')}>Approved</span>   // 'chip gold'
// The colour rules (desk.css, .router/screens-spec.md): gold only for what the Client agreed or approved (Approved,
// Delivered, Won); red (`risk`) only for lateness, which only DelayedChip draws. Blocked, Out of scope, Changes
// requested, Paused, Cancelled, Lost and priorities are never gold or red.
import type {
  ClientStatus,
  DeliverableState,
  EnquiryStage,
  Priority,
  ProjectStatus,
  RetainerStatus,
  TaskState,
  WorkstreamKind,
} from '@/lib/domain'

/** A Deliverable state. Approved and Delivered → 'chip gold'; Not started → 'chip mute'; the rest → 'chip'. */
export function stateChipClass(state: DeliverableState): string {
  if (state === 'approved' || state === 'delivered') return 'chip gold'
  if (state === 'not_started') return 'chip mute'
  return 'chip'
}

/** A task state. To do and Done → 'chip mute'; In progress and In review → 'chip'. */
export function taskStateChipClass(state: TaskState): string {
  return state === 'todo' || state === 'done' ? 'chip mute' : 'chip'
}

/** A priority. Urgent → 'chip solid'; High → 'chip'; Normal and Low → 'chip mute'. */
export function priorityChipClass(p: Priority): string {
  if (p === 'urgent') return 'chip solid'
  if (p === 'high') return 'chip'
  return 'chip mute'
}

/** A Project's priority as its chip says it: null for Normal (no chip), 'Urgent', 'High priority', 'Low priority'. */
export function projectPriorityLabel(p: Priority): string | null {
  if (p === 'normal') return null
  return p === 'urgent' ? 'Urgent' : p === 'high' ? 'High priority' : 'Low priority'
}

/** An Enquiry's Stage. New → 'chip solid'; Won → 'chip gold'; Lost → 'chip mute'; the rest → 'chip'. */
export function enquiryChipClass(stage: EnquiryStage): string {
  if (stage === 'new') return 'chip solid'
  if (stage === 'won') return 'chip gold'
  if (stage === 'lost') return 'chip mute'
  return 'chip'
}

/** A Project status. Active → 'chip'; Paused, Completed and Cancelled → 'chip mute'. Never gold or red. */
export function projectStatusChipClass(status: ProjectStatus): string {
  return status === 'active' ? 'chip' : 'chip mute'
}

/** A Client status. Active and Prospect → 'chip'; Past → 'chip mute'. */
export function clientStatusChipClass(status: ClientStatus): string {
  return status === 'past' ? 'chip mute' : 'chip'
}

/** A Retainer's status. Running → 'chip'; Paused and Ended → 'chip mute'. */
export function retainerChipClass(status: RetainerStatus): string {
  return status === 'running' ? 'chip' : 'chip mute'
}

/** A Workstream's kind (Fixed-scope, Retainer): always 'chip mute', as on the Project page. */
export function kindChipClass(kind: WorkstreamKind): string {
  void kind
  return 'chip mute'
}

/** 'Delayed 2 days', 'Delayed 1 day', or 'Delayed' when the days are not known. */
export function delayedLabel(days?: number | null): string {
  if (!days || days < 1) return 'Delayed'
  return `Delayed ${days} ${days === 1 ? 'day' : 'days'}`
}
