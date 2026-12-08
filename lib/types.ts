// Row shapes used across the app. Each matches a table in lib/schema.ts (not every column is listed
// on purpose: select what you need and extend the type locally with `&`).
// The money columns of `enquiries` and `projects` are left out on purpose: only lib/money.ts reads them.
import type {
  AuditKind,
  Category,
  DeliverableState,
  Department,
  EnquiryStage,
  Level,
  LinkKind,
  NoteKind,
  Priority,
  ProjectStatus,
  RetainerStatus,
  TaskState,
  WorkstreamKind,
} from './domain'

export type User = {
  id: string
  email: string
  name: string
  level: Level
  job: string | null
  theme: string
  active: number
  client_id: string | null
}

export type Client = {
  id: string
  name: string
  legal_name: string | null
  website: string | null
  industry: string | null
  city: string | null
  billing_address: string | null
  gstin: string | null
  how_found: string | null
  about: string | null
  owner_id: string | null
  created_by: string | null
  created_at: string
  archived_at: string | null
}

export type UserDepartment = { user_id: string; department: Department }

export type Contact = {
  id: string
  client_id: string
  name: string
  title: string | null
  organisation: string | null
  email: string | null
  phone: string | null
  is_primary: number
  note: string | null
  user_id: string | null
  created_at: string
  archived_at: string | null
}

export type Enquiry = {
  id: string
  client_id: string
  title: string
  description: string | null
  source: string | null
  stage: EnquiryStage
  owner_id: string | null
  contact_id: string | null
  received_on: string
  proposal_sent_on: string | null
  decided_on: string | null
  lost_reason: string | null
  created_by: string | null
  created_at: string
  archived_at: string | null
}

export type EnquiryCategory = { enquiry_id: string; category: Category }

export type Project = {
  id: string
  client_id: string
  enquiry_id: string
  code: string
  name: string
  status: ProjectStatus
  priority: Priority
  brief: string | null
  objectives: string | null
  scope: string | null
  assumptions: string | null
  owner_id: string | null
  start_on: string | null
  due_on: string | null
  status_changed_on: string | null
  status_note: string | null
  created_by: string | null
  created_at: string
  archived_at: string | null
}

export type ProjectMember = { project_id: string; user_id: string; added_by: string | null; added_at: string }

export type ProjectContact = { project_id: string; contact_id: string }

export type ClientNote = {
  id: string
  client_id: string
  project_id: string | null
  enquiry_id: string | null
  kind: NoteKind
  body: string
  happened_on: string
  author_id: string
  created_at: string
  archived_at: string | null
}

export type Template = { category: Category; default_kind: WorkstreamKind; updated_at: string | null; updated_by: string | null }

export type TemplateStage = {
  id: string
  category: Category
  name: string
  what_happens: string | null
  finished_when: string | null
  sort: number
  archived_at: string | null
}

export type TemplateTask = {
  id: string
  category: Category
  stage_id: string | null
  parent_id: string | null
  title: string
  description: string | null
  priority: Priority
  estimate_hours: number | null
  due_rule: string | null
  first_cycle_only: number
  department: Department | null
  sort: number
  archived_at: string | null
}

export type TemplateDeliverable = {
  id: string
  category: Category
  name: string
  description: string | null
  stage_id: string | null
  rounds_agreed: number
  sort: number
  archived_at: string | null
}

export type TemplateMilestone = {
  id: string
  category: Category
  name: string
  stage_id: string | null
  when_note: string | null
  sort: number
  archived_at: string | null
}

export type Workstream = {
  id: string
  project_id: string
  category: Category
  kind: WorkstreamKind
  stage_id: string | null
  lead_id: string | null
  start_on: string | null
  due_on: string | null
  done_on: string | null
  blocked_at: string | null
  blocked_reason: string | null
  blocked_by: string | null
  retainer_status: RetainerStatus | null
  retainer_ended_on: string | null
  sort: number
  created_at: string
  archived_at: string | null
}

export type WorkstreamStage = {
  id: string
  workstream_id: string
  name: string
  what_happens: string | null
  finished_when: string | null
  sort: number
  skipped: number
  started_on: string | null
  finished_on: string | null
  created_at: string
}

export type Cycle = {
  id: string
  workstream_id: string
  month: string
  starts_on: string
  ends_on: string
  stage_id: string | null
  made_by: string
  created_at: string
}

export type Milestone = {
  id: string
  workstream_id: string
  cycle_id: string | null
  stage_id: string | null
  name: string
  due_on: string | null
  done_on: string | null
  note: string | null
  recurring: number
  sort: number
  shared_at: string | null
  shared_by: string | null
  created_by: string | null
  created_at: string
  archived_at: string | null
}

export type Deliverable = {
  id: string
  workstream_id: string
  cycle_id: string | null
  stage_id: string | null
  name: string
  description: string | null
  state: DeliverableState
  state_changed_at: string | null
  owner_id: string | null
  due_on: string | null
  rounds_agreed: number
  rounds_used: number
  recurring: number
  approved_on: string | null
  delivered_on: string | null
  sort: number
  shared_at: string | null
  shared_by: string | null
  created_by: string | null
  created_at: string
  archived_at: string | null
}

export type DeliverableEvent = {
  id: string
  deliverable_id: string
  at: string
  user_id: string | null
  user_name: string | null
  from_state: DeliverableState | null
  to_state: DeliverableState
  round: number | null
  note: string | null
  file_id: string | null
}

/** [LATER] A Review file or a Final. */
export type FileRow = {
  id: string
  deliverable_id: string
  name: string
  label: string | null
  version: number
  size: number
  received: number
  mime: string | null
  kind: 'image' | 'video' | 'pdf' | 'other'
  width: number | null
  height: number | null
  duration: number | null
  path: string | null
  complete: number
  shared: number
  note: string | null
  uploaded_by: string | null
  uploaded_at: string
  role: 'review' | 'final'
}

/** [LATER] One message in a Deliverable's Team thread or Client thread. */
export type DeliverableComment = {
  id: string
  deliverable_id: string
  thread: 'team' | 'client'
  file_id: string | null
  round: number | null
  author_id: string
  body: string
  x: number | null
  y: number | null
  t: number | null
  created_at: string
  edited_at: string | null
  archived_at: string | null
}

export type Link = {
  id: string
  project_id: string
  workstream_id: string | null
  deliverable_id: string | null
  task_id: string | null
  kind: LinkKind
  label: string
  url: string
  added_by: string | null
  added_at: string
  shared_at: string | null
  shared_by: string | null
  archived_at: string | null
}

export type Task = {
  id: string
  project_id: string
  workstream_id: string
  cycle_id: string | null
  stage_id: string | null
  deliverable_id: string | null
  parent_id: string | null
  title: string
  description: string | null
  assignee_id: string | null
  reviewer_id: string | null
  state: TaskState
  priority: Priority
  start_on: string | null
  due_on: string | null
  due_rule: string | null
  estimate_hours: number | null
  recurring: number
  done_at: string | null
  sort: number
  created_by: string | null
  created_at: string
  archived_at: string | null
  /** Kept from the Template task it was made from; null for a task made by hand. */
  department: Department | null
}

export type TaskBlock = { task_id: string; blocked_by_id: string }

export type TaskComment = {
  id: string
  task_id: string
  author_id: string
  body: string
  created_at: string
  edited_at: string | null
  archived_at: string | null
}

export type TaskChecklistItem = {
  id: string
  task_id: string
  text: string
  done: number
  sort: number
  done_by: string | null
  done_at: string | null
}

export type Activity = {
  id: string
  at: string
  user_id: string | null
  user_name: string | null
  level: string | null
  what: string
  detail: string | null
  project_id: string | null
  ip: string | null
  kind: AuditKind
  subject_type: string | null
  subject_id: string | null
  old_value: string | null
  new_value: string | null
  client_id: string | null
}

export type DigestRun = { day: string; user_id: string }

export type Counter = { key: string; n: number }

/** What a server action answers. */
export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string }
