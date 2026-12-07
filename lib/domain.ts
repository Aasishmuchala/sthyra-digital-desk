// The fixed lists of the desk, with the words the screens show for each. The database's CHECK constraints are built
// from these same tuples (lib/schema.ts), so the two cannot drift. A new value is a numbered migration that widens the
// CHECK, plus one line here. Words follow GLOSSARY.md exactly.

export const LEVELS = ['admin', 'manager', 'member', 'client'] as const
export type Level = (typeof LEVELS)[number]
export const LEVELS_LABEL: Record<Level, string> = { admin: 'Admin', manager: 'Manager', member: 'Member', client: 'Client' }

export const DEPARTMENTS = ['creative', 'marketing', 'development'] as const
export type Department = (typeof DEPARTMENTS)[number]
export const DEPARTMENTS_LABEL: Record<Department, string> = { creative: 'Creative', marketing: 'Marketing', development: 'Development' }

export const CATEGORIES = [
  'branding',
  'website',
  'social_media',
  'campaigns',
  'performance_marketing',
  'branding_strategy',
  'brand_experience',
] as const
export type Category = (typeof CATEGORIES)[number]
export const CATEGORIES_LABEL: Record<Category, string> = {
  branding: 'Branding',
  website: 'Website',
  social_media: 'Social Media',
  campaigns: 'Campaigns',
  performance_marketing: 'Performance Marketing',
  branding_strategy: 'Branding Strategy',
  brand_experience: 'Brand Experience',
}

export const WORKSTREAM_KINDS = ['fixed', 'retainer'] as const
export type WorkstreamKind = (typeof WORKSTREAM_KINDS)[number]
export const WORKSTREAM_KINDS_LABEL: Record<WorkstreamKind, string> = { fixed: 'Fixed-scope', retainer: 'Retainer' }

export const ENQUIRY_STAGES = ['new', 'discovery', 'proposal_sent', 'won', 'lost'] as const
export type EnquiryStage = (typeof ENQUIRY_STAGES)[number]
export const ENQUIRY_STAGES_LABEL: Record<EnquiryStage, string> = {
  new: 'New',
  discovery: 'Discovery',
  proposal_sent: 'Proposal sent',
  won: 'Won',
  lost: 'Lost',
}

export const PROJECT_STATUSES = ['active', 'paused', 'completed', 'cancelled'] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]
export const PROJECT_STATUSES_LABEL: Record<ProjectStatus, string> = {
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

export const DELIVERABLE_STATES = [
  'not_started',
  'in_progress',
  'internal_review',
  'with_client',
  'changes_requested',
  'approved',
  'delivered',
] as const
export type DeliverableState = (typeof DELIVERABLE_STATES)[number]
export const DELIVERABLE_STATES_LABEL: Record<DeliverableState, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  internal_review: 'Internal review',
  with_client: 'With client',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  delivered: 'Delivered',
}

export const TASK_STATES = ['todo', 'in_progress', 'in_review', 'done'] as const
export type TaskState = (typeof TASK_STATES)[number]
export const TASK_STATES_LABEL: Record<TaskState, string> = { todo: 'To do', in_progress: 'In progress', in_review: 'In review', done: 'Done' }

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const
export type Priority = (typeof PRIORITIES)[number]
export const PRIORITIES_LABEL: Record<Priority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }

export const RETAINER_STATUSES = ['running', 'paused', 'ended'] as const
export type RetainerStatus = (typeof RETAINER_STATUSES)[number]
export const RETAINER_STATUSES_LABEL: Record<RetainerStatus, string> = { running: 'Running', paused: 'Paused', ended: 'Ended' }

/** Worked out from a Client's Projects, never stored. */
export const CLIENT_STATUSES = ['prospect', 'active', 'past'] as const
export type ClientStatus = (typeof CLIENT_STATUSES)[number]
export const CLIENT_STATUSES_LABEL: Record<ClientStatus, string> = { prospect: 'Prospect', active: 'Active', past: 'Past' }

export const NOTE_KINDS = ['note', 'meeting', 'call', 'decision'] as const
export type NoteKind = (typeof NOTE_KINDS)[number]
export const NOTE_KINDS_LABEL: Record<NoteKind, string> = { note: 'Note', meeting: 'Meeting', call: 'Call', decision: 'Decision' }

export const LINK_KINDS = ['working', 'reference'] as const
export type LinkKind = (typeof LINK_KINDS)[number]
export const LINK_KINDS_LABEL: Record<LinkKind, string> = { working: 'Working file', reference: 'Reference' }

/** The six audited kinds are kept for ever; `other` (sign-ins and the like) is cleared after 400 days. */
export const AUDIT_KINDS = ['stage', 'status', 'deliverable_state', 'assignment', 'dates', 'value', 'other'] as const
export type AuditKind = (typeof AUDIT_KINDS)[number]
export const AUDIT_KINDS_LABEL: Record<AuditKind, string> = {
  stage: 'Stage',
  status: 'Status',
  deliverable_state: 'Deliverable state',
  assignment: 'Assignment',
  dates: 'Dates',
  value: 'Value',
  other: 'Other',
}
