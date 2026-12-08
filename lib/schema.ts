// Digital desk: the whole data model, made in Postgres on the first start. Dates are text 'YYYY-MM-DD'; times are
// ISO text; money is whole rupees; 0/1 flags are integers; byte counts and millisecond times are BIGINT.
// The SQL lives here as text (never read from disk at run time: a Vercel function does not carry loose files).
// A later change to a table goes in lib/migrations/ (see its README), never as an edit to BASE below.
// Nothing is deleted: business rows carry `archived_at`, and no business table's foreign key cascades.
// [LATER] marks what exists only for a later phase and is unused in Phase 1.
import type postgres from 'postgres'
import { randomBytes } from 'node:crypto'
import { migrations } from './migrations/index'
import { seed } from './seed'
import { TEMPLATES } from './templates-seed'
import {
  AUDIT_KINDS,
  CATEGORIES,
  DELIVERABLE_STATES,
  DEPARTMENTS,
  ENQUIRY_STAGES,
  LEVELS,
  LINK_KINDS,
  NOTE_KINDS,
  PRIORITIES,
  PROJECT_STATUSES,
  RETAINER_STATUSES,
  TASK_STATES,
  WORKSTREAM_KINDS,
} from './domain'

/** Any fixed number: every server that starts at once queues on this lock, so the tables are made exactly once. */
const LOCK_KEY = 7_406_211_902

/** `'a','b','c'` for a CHECK (x IN (...)), from one of lib/domain.ts's lists. */
const among = (list: readonly string[]) => list.map((v) => `'${v}'`).join(',')

/** The first version of the data model, recorded as BASE_NAME in `migrations`. Tables in the order they refer to each other. */
const BASE_NAME = '000-base'
const BASE = `
CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,               -- "Kaveri Estates"
  legal_name TEXT, website TEXT,
  industry TEXT,                    -- the sector: "Real estate"
  city TEXT, billing_address TEXT, gstin TEXT, how_found TEXT, about TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email CITEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN (${among(LEVELS)})), -- 'client' [LATER]
  job TEXT,                         -- "Designer", "Performance lead"
  password_hash TEXT NOT NULL,
  theme TEXT NOT NULL DEFAULT 'lavender',
  active INTEGER NOT NULL DEFAULT 1,
  client_id TEXT REFERENCES clients(id), -- [LATER: a client login]
  created_at TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 0,
  password_changed_at TEXT,
  last_sign_in_at TEXT,
  phone TEXT,
  digest INTEGER NOT NULL DEFAULT 1 -- 1 = the morning email of due and overdue tasks
);

ALTER TABLE clients ADD COLUMN IF NOT EXISTS owner_id TEXT REFERENCES users(id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,              -- sha256 of the cookie token
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- keys: design_mode ('each'|'one'), studio_theme, client_theme ('same' or a theme id)

-- A label only; it grants no access, and one person may carry several.
CREATE TABLE IF NOT EXISTS user_departments (
  user_id TEXT NOT NULL REFERENCES users(id),
  department TEXT NOT NULL CHECK (department IN (${among(DEPARTMENTS)})),
  PRIMARY KEY (user_id, department)
);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  name TEXT NOT NULL, title TEXT,
  organisation TEXT,                -- set when the person is from an outside party (the developer's architect)
  email CITEXT, phone TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  user_id TEXT REFERENCES users(id), -- [LATER: their client login]
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS enquiries (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  title TEXT NOT NULL, description TEXT, source TEXT,
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN (${among(ENQUIRY_STAGES)})),
  expected_value BIGINT,            -- read and written only in lib/money.ts
  expected_monthly INTEGER NOT NULL DEFAULT 0, -- 1 = the value is for a month
  owner_id TEXT REFERENCES users(id),
  contact_id TEXT REFERENCES contacts(id),
  received_on TEXT NOT NULL, proposal_sent_on TEXT, decided_on TEXT, lost_reason TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS enquiry_categories (
  enquiry_id TEXT NOT NULL REFERENCES enquiries(id),
  category TEXT NOT NULL CHECK (category IN (${among(CATEGORIES)})),
  PRIMARY KEY (enquiry_id, category)
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  enquiry_id TEXT NOT NULL UNIQUE REFERENCES enquiries(id), -- every Project is a Won Enquiry
  code TEXT NOT NULL UNIQUE,        -- "SD-26-001"
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN (${among(PROJECT_STATUSES)})),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN (${among(PRIORITIES)})),
  brief TEXT, objectives TEXT, scope TEXT, assumptions TEXT,
  owner_id TEXT REFERENCES users(id),
  start_on TEXT, due_on TEXT,
  agreed_value BIGINT,              -- read and written only in lib/money.ts
  agreed_monthly INTEGER NOT NULL DEFAULT 0, -- 1 = the value is for a month
  status_changed_on TEXT, status_note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT NOT NULL REFERENCES projects(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  added_by TEXT,
  added_at TEXT NOT NULL,
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS project_contacts (
  project_id TEXT NOT NULL REFERENCES projects(id),
  contact_id TEXT NOT NULL REFERENCES contacts(id),
  PRIMARY KEY (project_id, contact_id)
);

CREATE TABLE IF NOT EXISTS client_notes (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  project_id TEXT REFERENCES projects(id),
  enquiry_id TEXT REFERENCES enquiries(id),
  kind TEXT NOT NULL DEFAULT 'note' CHECK (kind IN (${among(NOTE_KINDS)})),
  body TEXT NOT NULL,
  happened_on TEXT NOT NULL,
  author_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  archived_at TEXT
);

-- Templates: one per Category. A Workstream copies its Template when made and is independent of it afterwards.
CREATE TABLE IF NOT EXISTS templates (
  category TEXT PRIMARY KEY CHECK (category IN (${among(CATEGORIES)})),
  default_kind TEXT NOT NULL CHECK (default_kind IN (${among(WORKSTREAM_KINDS)})),
  updated_at TEXT, updated_by TEXT
);

CREATE TABLE IF NOT EXISTS template_stages (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL REFERENCES templates(category),
  name TEXT NOT NULL, what_happens TEXT, finished_when TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS template_tasks (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL REFERENCES templates(category),
  stage_id TEXT REFERENCES template_stages(id),
  parent_id TEXT REFERENCES template_tasks(id),
  title TEXT NOT NULL, description TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN (${among(PRIORITIES)})),
  estimate_hours NUMERIC(6,2),
  due_rule TEXT,                    -- one of the four forms in lib/dates.ts
  first_cycle_only INTEGER NOT NULL DEFAULT 0, -- Retainers: made in the first Cycle only
  department TEXT CHECK (department IS NULL OR department IN (${among(DEPARTMENTS)})),
  sort INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS template_deliverables (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL REFERENCES templates(category),
  name TEXT NOT NULL, description TEXT,
  stage_id TEXT REFERENCES template_stages(id), -- the Stage it is made in
  rounds_agreed INTEGER NOT NULL DEFAULT 2 CHECK (rounds_agreed >= 0),
  sort INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS template_milestones (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL REFERENCES templates(category),
  name TEXT NOT NULL,
  stage_id TEXT REFERENCES template_stages(id), -- the Stage it closes
  when_note TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT
);

-- The work of one Category inside a Project.
CREATE TABLE IF NOT EXISTS workstreams (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  category TEXT NOT NULL CHECK (category IN (${among(CATEGORIES)})),
  kind TEXT NOT NULL CHECK (kind IN (${among(WORKSTREAM_KINDS)})),
  lead_id TEXT REFERENCES users(id),
  start_on TEXT, due_on TEXT, done_on TEXT,
  blocked_at TEXT, blocked_reason TEXT, blocked_by TEXT REFERENCES users(id),
  retainer_status TEXT CHECK (retainer_status IN (${among(RETAINER_STATUSES)})),
  retainer_ended_on TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  archived_at TEXT,
  UNIQUE (project_id, category),
  CHECK ((blocked_at IS NULL) = (blocked_reason IS NULL)),
  CHECK ((kind = 'retainer') = (retainer_status IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS workstream_stages (
  id TEXT PRIMARY KEY,
  workstream_id TEXT NOT NULL REFERENCES workstreams(id),
  name TEXT NOT NULL, what_happens TEXT, finished_when TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  started_on TEXT, finished_on TEXT,
  created_at TEXT NOT NULL
);

-- The current Stage of a Fixed-scope Workstream (a Retainer's is its Cycle's).
ALTER TABLE workstreams ADD COLUMN IF NOT EXISTS stage_id TEXT REFERENCES workstream_stages(id);

-- One calendar month of a Retainer.
CREATE TABLE IF NOT EXISTS cycles (
  id TEXT PRIMARY KEY,
  workstream_id TEXT NOT NULL REFERENCES workstreams(id),
  month TEXT NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'), -- 'YYYY-MM'
  starts_on TEXT NOT NULL, ends_on TEXT NOT NULL,
  stage_id TEXT REFERENCES workstream_stages(id),
  made_by TEXT NOT NULL,            -- 'job' or a user id
  created_at TEXT NOT NULL,
  UNIQUE (workstream_id, month)
);

CREATE TABLE IF NOT EXISTS milestones (
  id TEXT PRIMARY KEY,
  workstream_id TEXT NOT NULL REFERENCES workstreams(id),
  cycle_id TEXT REFERENCES cycles(id),
  stage_id TEXT REFERENCES workstream_stages(id), -- the Stage it closes
  name TEXT NOT NULL,
  due_on TEXT,                      -- empty until a Manager sets it; only a dated Milestone can be Delayed
  done_on TEXT, note TEXT,
  recurring INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  shared_at TEXT, shared_by TEXT,   -- [LATER]
  created_by TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS deliverables (
  id TEXT PRIMARY KEY,
  workstream_id TEXT NOT NULL REFERENCES workstreams(id),
  cycle_id TEXT REFERENCES cycles(id),
  stage_id TEXT REFERENCES workstream_stages(id), -- the Stage it is made in
  name TEXT NOT NULL, description TEXT,
  state TEXT NOT NULL DEFAULT 'not_started' CHECK (state IN (${among(DELIVERABLE_STATES)})),
  state_changed_at TEXT,
  owner_id TEXT REFERENCES users(id),
  due_on TEXT,
  rounds_agreed INTEGER NOT NULL DEFAULT 2 CHECK (rounds_agreed >= 0),
  rounds_used INTEGER NOT NULL DEFAULT 0 CHECK (rounds_used >= 0),
  recurring INTEGER NOT NULL DEFAULT 0,
  approved_on TEXT, delivered_on TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  shared_at TEXT, shared_by TEXT,   -- [LATER]
  created_by TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

-- Every change of a Deliverable's state, kept for ever (Phase 2 adds the Client's approvals here).
CREATE TABLE IF NOT EXISTS deliverable_events (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id),
  at TEXT NOT NULL,
  user_id TEXT, user_name TEXT,
  from_state TEXT, to_state TEXT NOT NULL,
  round INTEGER, note TEXT,
  file_id TEXT                      -- [LATER: the Review file a Client decision was about]
);

-- [LATER: whole table; Review files and Finals.] The sister desk's files table column for column.
CREATE TABLE IF NOT EXISTS files (     -- every uploaded version of a deliverable
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id),
  name TEXT NOT NULL,                  -- the original file name
  label TEXT,                          -- "Logo option 2 · Dark"
  version INTEGER NOT NULL DEFAULT 1,
  size BIGINT NOT NULL DEFAULT 0,      -- bytes expected
  received BIGINT NOT NULL DEFAULT 0,  -- bytes stored so far
  mime TEXT, kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('image','video','pdf','other')),
  width INTEGER, height INTEGER, duration DOUBLE PRECISION,
  path TEXT,                           -- the object's name in its storage
  complete INTEGER NOT NULL DEFAULT 0,
  shared INTEGER NOT NULL DEFAULT 0,   -- 1 = Shared: the client can see it
  note TEXT,                           -- a line for the client
  uploaded_by TEXT REFERENCES users(id), uploaded_at TEXT NOT NULL,
  storage TEXT NOT NULL DEFAULT 'local', -- 'local' (the app's disk) or 's3' (a bucket)
  upload_id TEXT,                      -- the bucket's multipart upload id while a direct upload is unfinished
  part_size BIGINT,                    -- the part size the upload was planned with (bytes), so a resume splits the same way
  touched_at TEXT,                     -- the last time a piece arrived or parts were signed, so abandoned uploads can be swept
  role TEXT NOT NULL DEFAULT 'review' CHECK (role IN ('review','final'))
);

-- [LATER: whole table; the Team thread and the Client thread.]
CREATE TABLE IF NOT EXISTS deliverable_comments (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id),
  thread TEXT NOT NULL CHECK (thread IN ('team','client')),
  file_id TEXT REFERENCES files(id),
  round INTEGER,
  author_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  x DOUBLE PRECISION, y DOUBLE PRECISION, -- a pin on a picture, 0..1
  t DOUBLE PRECISION,                  -- a moment in a film, seconds
  created_at TEXT NOT NULL, edited_at TEXT, archived_at TEXT
);

-- Working-file links and references (no uploads in Phase 1).
CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  workstream_id TEXT REFERENCES workstreams(id),
  deliverable_id TEXT REFERENCES deliverables(id),
  kind TEXT NOT NULL DEFAULT 'working' CHECK (kind IN (${among(LINK_KINDS)})),
  label TEXT NOT NULL, url TEXT NOT NULL,
  added_by TEXT REFERENCES users(id),
  added_at TEXT NOT NULL,
  shared_at TEXT, shared_by TEXT,      -- [LATER]
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  workstream_id TEXT NOT NULL REFERENCES workstreams(id),
  cycle_id TEXT REFERENCES cycles(id),
  stage_id TEXT REFERENCES workstream_stages(id),
  deliverable_id TEXT REFERENCES deliverables(id),
  parent_id TEXT REFERENCES tasks(id), -- subtasks go one level deep
  title TEXT NOT NULL, description TEXT,
  assignee_id TEXT REFERENCES users(id),
  reviewer_id TEXT REFERENCES users(id),
  state TEXT NOT NULL DEFAULT 'todo' CHECK (state IN (${among(TASK_STATES)})),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN (${among(PRIORITIES)})),
  start_on TEXT, due_on TEXT,
  due_rule TEXT,                       -- kept from the Template so a date can be worked out later
  estimate_hours NUMERIC(6,2),
  recurring INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  archived_at TEXT,
  CHECK (parent_id IS NULL OR parent_id <> id)
);

ALTER TABLE links ADD COLUMN IF NOT EXISTS task_id TEXT REFERENCES tasks(id);
-- Who usually does it, kept from the Template task it was made from (a hint: such a task arrives unassigned).
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS department TEXT CHECK (department IS NULL OR department IN (${among(DEPARTMENTS)}));

CREATE TABLE IF NOT EXISTS task_blocks (   -- task_id waits for blocked_by_id
  task_id TEXT NOT NULL REFERENCES tasks(id),
  blocked_by_id TEXT NOT NULL REFERENCES tasks(id),
  PRIMARY KEY (task_id, blocked_by_id),
  CHECK (task_id <> blocked_by_id)
);

CREATE TABLE IF NOT EXISTS task_comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL, edited_at TEXT, archived_at TEXT
);

CREATE TABLE IF NOT EXISTS task_checklist (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  done_by TEXT, done_at TEXT
);

-- Failed sign-in counting, kept in the database so it holds across restarts and many server processes.
CREATE TABLE IF NOT EXISTS sign_in_tries (
  key TEXT PRIMARY KEY,                -- sha256 of "email|sender", so the table holds no addresses
  n INTEGER NOT NULL,
  since TEXT NOT NULL
);

-- Notices in the tool, emails in an outbox, and one-time links for choosing a password.
CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at TEXT NOT NULL,                    -- ISO time
  kind TEXT NOT NULL,                  -- 'task-given', 'files-shared', 'late-files' ...
  title TEXT NOT NULL,
  body TEXT,
  href TEXT,                           -- a path inside the desk, '/my-tasks'
  read_at TEXT
);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  to_email CITEXT NOT NULL,
  to_name TEXT,
  subject TEXT NOT NULL,
  text TEXT NOT NULL,
  html TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','held')),
  tries INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at TEXT,
  kind TEXT,
  next_at TEXT                         -- a queued email is not tried again before this time
);

CREATE TABLE IF NOT EXISTS reset_tokens (
  id TEXT PRIMARY KEY,                 -- sha256 of the token; the token itself is only in the email
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'reset' CHECK (kind IN ('reset','invite')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

-- Every "Forgotten your password?" request, to limit how often one address or one sender can ask.
CREATE TABLE IF NOT EXISTS reset_asks (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  email CITEXT NOT NULL,
  sender TEXT NOT NULL
);

-- Who did what: the activity page and the audit log. Names and Levels are copied in so the record survives a person
-- being removed. The six audited kinds are kept for ever; 'other' is cleared after 400 days.
-- Never holds passwords, tokens or file contents.
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  user_id TEXT,
  user_name TEXT,
  level TEXT,
  what TEXT NOT NULL,
  detail TEXT,
  project_id TEXT,
  ip TEXT,
  kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN (${among(AUDIT_KINDS)})),
  subject_type TEXT,                   -- 'workstream', 'deliverable', 'task', 'project', 'enquiry' ...
  subject_id TEXT,
  old_value TEXT, new_value TEXT,
  client_id TEXT
);

-- One row per counted try, for lib/security/limit.ts. Times are milliseconds since 1970; \`until\` is when the row
-- stops counting and may be deleted.
CREATE TABLE IF NOT EXISTS limit_hits (
  key TEXT NOT NULL,
  at BIGINT NOT NULL,
  until BIGINT NOT NULL
);

-- The morning email: one row per person per day it went to, so it goes once.
CREATE TABLE IF NOT EXISTS digest_runs (
  day TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (day, user_id)
);

-- Running numbers: 'project-26' → the last Project code number used in 2026.
CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, n INTEGER NOT NULL);

CREATE INDEX IF NOT EXISTS clients_by_owner ON clients(owner_id);
-- Two live Clients never share a name (in any case); lib/clients.ts answers its "name taken" refusal when this refuses.
CREATE UNIQUE INDEX IF NOT EXISTS clients_live_name ON clients (lower(name)) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS users_by_client ON users(client_id);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS contacts_by_client ON contacts(client_id);
CREATE INDEX IF NOT EXISTS contacts_by_user ON contacts(user_id);
CREATE INDEX IF NOT EXISTS enquiries_by_client ON enquiries(client_id);
CREATE INDEX IF NOT EXISTS enquiries_by_owner ON enquiries(owner_id);
CREATE INDEX IF NOT EXISTS enquiries_by_contact ON enquiries(contact_id);
CREATE INDEX IF NOT EXISTS projects_by_client ON projects(client_id);
CREATE INDEX IF NOT EXISTS projects_by_owner ON projects(owner_id);
CREATE INDEX IF NOT EXISTS project_members_by_user ON project_members(user_id);
CREATE INDEX IF NOT EXISTS project_contacts_by_contact ON project_contacts(contact_id);
CREATE INDEX IF NOT EXISTS client_notes_by_client ON client_notes(client_id, happened_on DESC);
CREATE INDEX IF NOT EXISTS client_notes_by_project ON client_notes(project_id);
CREATE INDEX IF NOT EXISTS client_notes_by_enquiry ON client_notes(enquiry_id);
CREATE INDEX IF NOT EXISTS client_notes_by_author ON client_notes(author_id);
CREATE INDEX IF NOT EXISTS template_stages_by_category ON template_stages(category, sort);
CREATE INDEX IF NOT EXISTS template_tasks_by_category ON template_tasks(category, sort);
CREATE INDEX IF NOT EXISTS template_tasks_by_stage ON template_tasks(stage_id);
CREATE INDEX IF NOT EXISTS template_tasks_by_parent ON template_tasks(parent_id);
CREATE INDEX IF NOT EXISTS template_deliverables_by_category ON template_deliverables(category, sort);
CREATE INDEX IF NOT EXISTS template_deliverables_by_stage ON template_deliverables(stage_id);
CREATE INDEX IF NOT EXISTS template_milestones_by_category ON template_milestones(category, sort);
CREATE INDEX IF NOT EXISTS template_milestones_by_stage ON template_milestones(stage_id);
CREATE INDEX IF NOT EXISTS workstreams_by_stage ON workstreams(stage_id);
CREATE INDEX IF NOT EXISTS workstreams_by_lead ON workstreams(lead_id);
CREATE INDEX IF NOT EXISTS workstreams_by_blocker ON workstreams(blocked_by);
CREATE INDEX IF NOT EXISTS workstream_stages_by_workstream ON workstream_stages(workstream_id, sort);
CREATE INDEX IF NOT EXISTS cycles_by_stage ON cycles(stage_id);
CREATE INDEX IF NOT EXISTS milestones_by_workstream ON milestones(workstream_id, sort);
CREATE INDEX IF NOT EXISTS milestones_by_cycle ON milestones(cycle_id);
CREATE INDEX IF NOT EXISTS milestones_by_stage ON milestones(stage_id);
CREATE INDEX IF NOT EXISTS milestones_by_due ON milestones(due_on);
CREATE INDEX IF NOT EXISTS deliverables_by_workstream ON deliverables(workstream_id, sort);
CREATE INDEX IF NOT EXISTS deliverables_by_cycle ON deliverables(cycle_id);
CREATE INDEX IF NOT EXISTS deliverables_by_stage ON deliverables(stage_id);
CREATE INDEX IF NOT EXISTS deliverables_by_owner ON deliverables(owner_id);
CREATE INDEX IF NOT EXISTS deliverables_by_due ON deliverables(due_on);
CREATE INDEX IF NOT EXISTS deliverable_events_by_deliverable ON deliverable_events(deliverable_id, at);
CREATE INDEX IF NOT EXISTS files_by_deliverable ON files(deliverable_id);
CREATE INDEX IF NOT EXISTS files_by_uploader ON files(uploaded_by);
CREATE INDEX IF NOT EXISTS files_unfinished ON files(complete, uploaded_at);
CREATE INDEX IF NOT EXISTS deliverable_comments_by_deliverable ON deliverable_comments(deliverable_id, thread);
CREATE INDEX IF NOT EXISTS deliverable_comments_by_file ON deliverable_comments(file_id);
CREATE INDEX IF NOT EXISTS deliverable_comments_by_author ON deliverable_comments(author_id);
CREATE INDEX IF NOT EXISTS links_by_project ON links(project_id);
CREATE INDEX IF NOT EXISTS links_by_workstream ON links(workstream_id);
CREATE INDEX IF NOT EXISTS links_by_deliverable ON links(deliverable_id);
CREATE INDEX IF NOT EXISTS links_by_task ON links(task_id);
CREATE INDEX IF NOT EXISTS links_by_adder ON links(added_by);
CREATE INDEX IF NOT EXISTS tasks_by_assignee ON tasks(assignee_id, state);
CREATE INDEX IF NOT EXISTS tasks_by_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS tasks_by_due ON tasks(due_on);
CREATE INDEX IF NOT EXISTS tasks_by_workstream ON tasks(workstream_id);
CREATE INDEX IF NOT EXISTS tasks_by_cycle ON tasks(cycle_id);
CREATE INDEX IF NOT EXISTS tasks_by_stage ON tasks(stage_id);
CREATE INDEX IF NOT EXISTS tasks_by_deliverable ON tasks(deliverable_id);
CREATE INDEX IF NOT EXISTS tasks_by_parent ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS tasks_by_reviewer ON tasks(reviewer_id);
CREATE INDEX IF NOT EXISTS tasks_by_creator ON tasks(created_by);
CREATE INDEX IF NOT EXISTS task_blocks_by_blocker ON task_blocks(blocked_by_id);
CREATE INDEX IF NOT EXISTS task_comments_by_task ON task_comments(task_id);
CREATE INDEX IF NOT EXISTS task_comments_by_author ON task_comments(author_id);
CREATE INDEX IF NOT EXISTS task_checklist_by_task ON task_checklist(task_id, sort);
CREATE INDEX IF NOT EXISTS sign_in_tries_since ON sign_in_tries(since);
CREATE INDEX IF NOT EXISTS notices_by_user ON notices(user_id, at);
CREATE INDEX IF NOT EXISTS notices_unread ON notices(user_id, read_at);
CREATE INDEX IF NOT EXISTS outbox_queue ON outbox(status, next_at);
CREATE INDEX IF NOT EXISTS outbox_by_status ON outbox(status, at);
CREATE INDEX IF NOT EXISTS outbox_by_at ON outbox(at);
CREATE INDEX IF NOT EXISTS reset_tokens_by_user ON reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS reset_asks_by_at ON reset_asks(at);
CREATE INDEX IF NOT EXISTS activity_at ON activity(at DESC, id DESC);
CREATE INDEX IF NOT EXISTS activity_user ON activity(user_id, at DESC);
CREATE INDEX IF NOT EXISTS activity_project ON activity(project_id, at DESC);
CREATE INDEX IF NOT EXISTS activity_kind ON activity(kind, at DESC);
CREATE INDEX IF NOT EXISTS activity_subject ON activity(subject_type, subject_id);
CREATE INDEX IF NOT EXISTS limit_hits_key ON limit_hits(key, at);
CREATE INDEX IF NOT EXISTS limit_hits_until ON limit_hits(until);
CREATE INDEX IF NOT EXISTS digest_runs_by_user ON digest_runs(user_id);
`

// The demo desk is for this Mac only: on Vercel DESK_DEMO is ignored, so a hosted desk never gets the demo people and
// their known passwords.
const demo = () => process.env.DESK_DEMO === '1' && !process.env.VERCEL
const PUBLIC_REFUSED =
  "The desk will not make its tables in the database's public schema. Put the desk's own login (ddesk_app) in " +
  'DATABASE_URL, so its tables go in its private schema ddesk, then deploy again: see DEPLOY.md, part A, step 3.'
const wanted = [BASE_NAME, ...migrations.map((m) => m.name)]

/** True when every change is recorded and no demo seed or Template seed is owed. One query; a missing table means "not yet". */
async function upToDate(sql: postgres.Sql | postgres.TransactionSql): Promise<boolean> {
  let row: { done: string[]; people: boolean; templated: boolean } | undefined
  try {
    [row] = await sql.unsafe<{ done: string[]; people: boolean; templated: boolean }[]>(
      `SELECT (SELECT coalesce(array_agg(name), '{}') FROM migrations) AS done, EXISTS (SELECT 1 FROM users) AS people,
              EXISTS (SELECT 1 FROM templates) AS templated`,
    )
  } catch (e) {
    if ((e as { code?: string }).code === '42P01') return false // undefined_table: a new database
    throw e
  }
  if (!row) return false
  const done = new Set(row.done)
  return wanted.every((n) => done.has(n)) && (row.people || !demo()) && (row.templated || TEMPLATES.length === 0)
}

/** Writes lib/templates-seed.ts into the empty `templates` tables: one row per Category, with its Stages, tasks,
 * Deliverables and Milestones. Stages are named in the seed; here they become ids. */
async function seedTemplates(t: postgres.TransactionSql): Promise<void> {
  const id = () => randomBytes(9).toString('base64url')
  const at = new Date().toISOString()
  for (const tpl of TEMPLATES) {
    await t.unsafe('INSERT INTO templates (category, default_kind, updated_at) VALUES ($1, $2, $3)', [tpl.category, tpl.defaultKind, at])
    const stages = new Map<string, string>()
    for (const [i, s] of tpl.stages.entries()) {
      const sid = id()
      stages.set(s.name, sid)
      await t.unsafe(
        'INSERT INTO template_stages (id, category, name, what_happens, finished_when, sort) VALUES ($1, $2, $3, $4, $5, $6)',
        [sid, tpl.category, s.name, s.whatHappens ?? null, s.finishedWhen ?? null, i],
      )
    }
    const stageOf = (name: string | null | undefined, what: string): string | null => {
      if (name == null) return null
      const sid = stages.get(name)
      if (!sid) throw new Error(`The ${tpl.category} Template's ${what} names a Stage it does not have: "${name}"`)
      return sid
    }
    for (const [i, k] of tpl.tasks.entries()) {
      await t.unsafe(
        `INSERT INTO template_tasks (id, category, stage_id, title, due_rule, first_cycle_only, department, sort)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id(), tpl.category, stageOf(k.stage, `task "${k.title}"`), k.title, k.due ?? null, k.firstCycleOnly ? 1 : 0, k.department ?? null, i],
      )
    }
    for (const [i, d] of tpl.deliverables.entries()) {
      await t.unsafe(
        `INSERT INTO template_deliverables (id, category, name, description, stage_id, rounds_agreed, sort)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id(), tpl.category, d.name, d.notes ?? null, stageOf(d.madeIn, `Deliverable "${d.name}"`), d.roundsAgreed ?? 2, i],
      )
    }
    for (const [i, m] of tpl.milestones.entries()) {
      await t.unsafe(
        'INSERT INTO template_milestones (id, category, name, stage_id, when_note, sort) VALUES ($1, $2, $3, $4, $5, $6)',
        [id(), tpl.category, m.name, stageOf(m.closes, `Milestone "${m.name}"`), m.when ?? null, i],
      )
    }
  }
}

/** Makes the tables (if missing), applies later changes once each, writes the starting Templates, and seeds the demo
 * desk when DESK_DEMO=1. */
export async function prepare(sql: postgres.Sql): Promise<void> {
  if (await upToDate(sql)) return
  // One transaction behind one lock: other servers starting now wait here, then find the work done.
  // (A transaction-level lock, because Supabase's pooler may move a session between connections.)
  await sql.begin(async (t) => {
    await t.unsafe(`SELECT pg_advisory_xact_lock(${LOCK_KEY})`)
    // Checked without touching a missing table: an error here would end the transaction.
    const [{ ok }] = await t.unsafe<{ ok: boolean }[]>(
      `SELECT to_regclass('migrations') IS NOT NULL AND to_regclass('users') IS NOT NULL AS ok`,
    )
    if (ok && (await upToDate(t))) return
    // A hosted desk signs in as its own login, whose tables go in its own schema; the `postgres` login would put them
    // in `public`, next to anything else in that Supabase project (and where Supabase's data service can reach them).
    if (process.env.VERCEL) {
      const [{ schema }] = await t.unsafe<{ schema: string | null }[]>('SELECT current_schema() AS schema')
      if (!schema || schema === 'public') throw new Error(PUBLIC_REFUSED)
    }
    await t.unsafe('CREATE EXTENSION IF NOT EXISTS citext').simple()
    await t.unsafe('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)').simple()
    const done = new Set((await t.unsafe<{ name: string }[]>('SELECT name FROM migrations')).map((r) => r.name))
    for (const m of [{ name: BASE_NAME, sql: BASE }, ...migrations]) {
      if (done.has(m.name)) continue
      try {
        await t.unsafe(m.sql).simple()
      } catch (e) {
        throw new Error(`The data change "${m.name}" failed: ${e instanceof Error ? e.message : String(e)}`)
      }
      await t.unsafe('INSERT INTO migrations (name, applied_at) VALUES ($1, $2)', [m.name, new Date().toISOString()])
    }
    // The starting Templates, once: after that they belong to Settings, and an emptied list is not refilled while
    // any Template row is left.
    if (TEMPLATES.length > 0) {
      const [{ n }] = await t.unsafe<{ n: number }[]>('SELECT count(*)::int AS n FROM templates')
      if (n === 0) await seedTemplates(t)
    }
    // The demo desk is for trying the tool out. A real installation starts empty and makes its first admin at /setup.
    if (demo()) {
      const [{ n }] = await t.unsafe<{ n: number }[]>('SELECT count(*)::int AS n FROM users')
      if (n === 0) await seed(t)
    }
  })
}
