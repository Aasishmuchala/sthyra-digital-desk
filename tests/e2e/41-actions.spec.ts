// Who may call what: every server action, by full coverage. The table below names each exported action of every
// 'use server' file under app/ (file, name), the lowest Level it allows, the shape of each argument, valid arguments,
// and the rows it would change. A first test compares the table with the build's server-reference-manifest.json and
// with the source both ways. Then, posting to each action as a tampered browser would (`callAction`):
//   - every action a Member may not use, called as Zoya Fernandes (Member) with valid arguments: 'You cannot do that.';
//   - every Admin-only action called as Kabir Sethi (Manager): 'You cannot do that.';
//   - every action a Member may use, called as Zoya with ids from SD-26-009 (she is not on it): 'That was not found.';
//     and, where the cell exists in `memberMay`, with ids on SD-26-011 that are not hers to change: 'You cannot do that.';
//   - every action called with no session: refused;
//   - one table-driven test per action file: as the lowest Level the action allows, arguments of the wrong shape
//     (none; a number, null, {}, [] and a 5,000-character string for an id; a string, null and [] for an input object)
//     answer below 500 with a refusal.
// In every case the action's own rows are read before and after, and so is a fingerprint of every table of the desk
// (all but sessions and the sign-in limiter's): nothing may change.
// Changes shared demo data, through the actions, as Meera Pillai (Manager), and puts it back at the end: before the
// calls it archives the Client Banyan Schools, the Enquiry "Lead generation ads", SD-26-004, SD-26-011's Branding
// Strategy Workstream, its Deliverable "Stationery set", the tasks "Design the guidelines pages" (SD-26-011) and "Point
// the domain, set redirects and check analytics" (SD-26-009); blocks SD-26-011's Branding Workstream; pauses SD-26-012's
// Social Media Retainer; adds a note to Aranya Living and one to SD-26-011, a comment, a checklist item and a "blocked
// by" on "Design the inner pages" (SD-26-011) and a checklist item, a "blocked by" and a working-file link on "Fix the
// bug list" (SD-26-009). Afterwards each is restored, resumed, unblocked, archived or removed again. Left behind: their
// activity rows, the two archived notes, the archived comment and the archived link.
import type { Browser, Page } from '@playwright/test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { callAction, expect, newSession, person, row, rows, test } from './fixtures'
import { APP_DIR, BASE, DIST, HOSTED, ROOT } from './env'

test.describe.configure({ mode: 'serial' })
test.skip(!!HOSTED, "The hosted desk's server-action ids are known only to its own build, which is not here.")

const NO = 'You cannot do that.'
const GONE = 'That was not found.'
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

// ---------------------------------------------------------------- the desk's rows, by name
/** Ids of the rows the table names, read from the database by code and name (never by a hard-coded id). */
type World = Record<string, string>
const W: World = {}
async function idOf(what: string, query: string, ...params: string[]): Promise<string> {
  const hit = await row<{ id: string }>(query, ...params)
  if (!hit) throw new Error(`No row for ${what}`)
  return hit.id
}
const project = (code: string) => idOf(code, 'SELECT id FROM projects WHERE code = ?', code)
const user = (name: string) => idOf(name, 'SELECT id FROM users WHERE name = ?', name)
const client = (name: string) => idOf(name, 'SELECT id FROM clients WHERE name = ?', name)
const ws = (code: string, category: string) =>
  idOf(`${code} ${category}`, 'SELECT w.id FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE p.code = ? AND w.category = ?', code, category)
const task = (code: string, title: string) =>
  idOf(`${code} ${title}`, 'SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = ? AND t.title = ? ORDER BY t.created_at LIMIT 1', code, title)
const deliverable = (code: string, name: string) =>
  idOf(
    `${code} ${name}`,
    'SELECT d.id FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id WHERE p.code = ? AND d.name = ?',
    code,
    name,
  )

async function loadWorld(): Promise<void> {
  Object.assign(W, {
    zoya: await user('Zoya Fernandes'),
    ananya: await user('Ananya Iyer'),
    meera: await user('Meera Pillai'),
    kabir: await user('Kabir Sethi'),
    farah: await user('Farah Khan'),
    aditi: await user('Aditi Bose'),
    p011: await project('SD-26-011'),
    p009: await project('SD-26-009'),
    p004: await project('SD-26-004'),
    aranya: await client('Aranya Living'),
    loom: await client('Loom & Leaf'),
    banyan: await client('Banyan Schools'),
    aranyaContact: await idOf('a Contact of Aranya Living', 'SELECT k.id FROM contacts k JOIN clients c ON c.id = k.client_id WHERE c.name = ? ORDER BY k.name LIMIT 1', 'Aranya Living'),
    openEnquiry: await idOf('Monthly social media', 'SELECT id FROM enquiries WHERE title = ?', 'Monthly social media'),
    leadEnquiry: await idOf('Lead generation ads', 'SELECT id FROM enquiries WHERE title = ?', 'Lead generation ads'),
    ws011web: await ws('SD-26-011', 'website'),
    ws011brand: await ws('SD-26-011', 'branding'),
    ws011strategy: await ws('SD-26-011', 'branding_strategy'),
    ret011: await ws('SD-26-011', 'social_media'),
    ret012: await ws('SD-26-012', 'social_media'),
    ws004: await ws('SD-26-004', 'branding'),
    ws009web: await ws('SD-26-009', 'website'),
    stationery: await deliverable('SD-26-011', 'Stationery set'),
    guidelines: await deliverable('SD-26-011', 'Brand guidelines'),
    homepage011: await deliverable('SD-26-011', 'Home page design'),
    build009: await deliverable('SD-26-009', 'Website build'),
    zoyaTask: await task('SD-26-011', 'Illustrations for the brand pattern'),
    innerPages: await task('SD-26-011', 'Design the inner pages'),
    stationeryTask: await task('SD-26-011', 'Design the stationery set'),
    guidelinesTask: await task('SD-26-011', 'Design the guidelines pages'),
    bugList: await task('SD-26-009', 'Fix the bug list'),
    crossBrowser: await task('SD-26-009', 'Cross-browser check on Safari and Firefox'),
    pointDomain: await task('SD-26-009', 'Point the domain, set redirects and check analytics'),
    comment009: await idOf('a comment on SD-26-009', "SELECT m.id FROM task_comments m JOIN tasks t ON t.id = m.task_id JOIN projects p ON p.id = t.project_id WHERE p.code = 'SD-26-009' AND m.archived_at IS NULL ORDER BY m.created_at LIMIT 1"),
    link011: await idOf('a link Meera added on SD-26-011', "SELECT l.id FROM links l JOIN projects p ON p.id = l.project_id JOIN users u ON u.id = l.added_by WHERE p.code = 'SD-26-011' AND u.name = 'Meera Pillai' AND l.archived_at IS NULL ORDER BY l.added_at, l.id LIMIT 1"),
    tStage: await idOf('a Website Template Stage', "SELECT id FROM template_stages WHERE category = 'website' AND archived_at IS NULL ORDER BY sort DESC LIMIT 1"),
    tTask: await idOf('a Website Template task', "SELECT id FROM template_tasks WHERE category = 'website' AND archived_at IS NULL ORDER BY sort DESC LIMIT 1"),
    tDeliverable: await idOf('a Website Template Deliverable', "SELECT id FROM template_deliverables WHERE category = 'website' AND archived_at IS NULL ORDER BY sort DESC LIMIT 1"),
    tMilestone: await idOf('a Website Template Milestone', "SELECT id FROM template_milestones WHERE category = 'website' AND archived_at IS NULL ORDER BY sort DESC LIMIT 1"),
  })
  // A Stage of SD-26-011's Website that is neither current nor skipped; the Retainer's current Cycle and a Stage it is not at.
  W.stage011 = await idOf(
    'a Stage of SD-26-011 Website',
    'SELECT s.id FROM workstream_stages s JOIN workstreams w ON w.id = s.workstream_id WHERE w.id = ? AND s.skipped = 0 AND s.id IS DISTINCT FROM w.stage_id ORDER BY s.sort DESC LIMIT 1',
    W.ws011web,
  )
  W.cycle011 = await idOf('a Cycle of SD-26-011 Social Media', 'SELECT id FROM cycles WHERE workstream_id = ? ORDER BY month DESC LIMIT 1', W.ret011)
  W.cycleStage = await idOf(
    'a Stage of SD-26-011 Social Media',
    'SELECT s.id FROM workstream_stages s JOIN cycles c ON c.workstream_id = s.workstream_id WHERE c.id = ? AND s.skipped = 0 AND s.id IS DISTINCT FROM c.stage_id ORDER BY s.sort DESC LIMIT 1',
    W.cycle011,
  )
  W.milestone011 = await idOf('a Milestone of SD-26-011 Website', 'SELECT id FROM milestones WHERE workstream_id = ? AND archived_at IS NULL ORDER BY sort LIMIT 1', W.ws011web)
  W.theme = (await row<{ value: string }>("SELECT value FROM settings WHERE key = 'studio_theme'"))?.value === 'mono' ? 'paper' : 'mono'
}

// ---------------------------------------------------------------- what may change: a fingerprint of the whole desk
/** One md5 per table of every row (users without their last sign-in); sessions and the sign-in limiter's tables move
 * on every sign-in and are left out. */
async function fingerprint(): Promise<Record<string, string>> {
  const tables = (
    await rows<{ t: string }>(
      "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY 1",
    )
  )
    .map((r) => r.t)
    .filter((t) => !['sessions', 'sign_in_tries', 'limit_hits'].includes(t))
  const source = (t: string) =>
    t === 'users'
      ? '(SELECT id, email, name, level, job, password_hash, theme, active, client_id, must_change, password_changed_at, phone, digest FROM users)'
      : t
  const sql = tables.map((t) => `SELECT '${t}' AS t, md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM ${source(t)} x`).join(' UNION ALL ')
  return Object.fromEntries((await rows<{ t: string; h: string }>(sql)).map((r) => [r.t, r.h]))
}

// ---------------------------------------------------------------- the table
type Level = 'admin' | 'manager' | 'member'
/** id: a row's id (or a Category key) the operation looks up; obj: an input object; ref: an id used only to name the page
 * refreshed after a success (the operation never reads it); other: a value kept valid in every call. */
type Kind = 'id' | 'obj' | 'ref' | 'other'
type Q = [string, ...string[]]
type Entry = {
  file: string
  name: string
  /** The lowest Level allowed; 'self' for the two that change only the caller's own row. */
  level: Level | 'self'
  kinds: Kind[]
  /** Valid arguments: what the screen would send. */
  args: () => unknown[]
  /** The rows the call would change. */
  rowsOf: (a: unknown[]) => Q[]
  /** Member actions: ids from SD-26-009 ('That was not found.'). */
  hidden?: () => unknown[]
  /** Member actions: ids on SD-26-011 that are not Zoya's to change ('You cannot do that.'). */
  notHers?: () => unknown[]
  /** Valid arguments for the lowest Level, where they differ from `args` (Zoya's own task, say). */
  own?: () => unknown[]
  /** The arguments are a form (useActionState): [previous state, fields]. */
  form?: true
}
const one = (table: string, id: unknown): Q => [`SELECT * FROM ${table} WHERE id = ?`, String(id)]
const count = (table: string, where = 'TRUE', ...p: string[]): Q => [`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`, ...p]
const TPL = 'app/settings/templates/actions.ts'
const WSA = 'app/projects/[code]/workstream-actions.ts'

const TABLE: Entry[] = [
  // ---- Clients: Admin and Manager
  { file: 'app/clients/actions.ts', name: 'createClient', level: 'manager', kinds: ['obj'], args: () => [{ name: 'Who Sees What Traders', city: 'Pune' }], rowsOf: () => [count('clients')] },
  { file: 'app/clients/actions.ts', name: 'updateClient', level: 'manager', kinds: ['id', 'obj'], args: () => [W.aranya, { city: 'Nowhere' }], rowsOf: (a) => [one('clients', a[0])] },
  { file: 'app/clients/actions.ts', name: 'archiveClient', level: 'manager', kinds: ['id'], args: () => [W.loom], rowsOf: (a) => [one('clients', a[0])] },
  { file: 'app/clients/actions.ts', name: 'restoreClient', level: 'manager', kinds: ['id'], args: () => [W.banyan], rowsOf: (a) => [one('clients', a[0])] },
  { file: 'app/clients/actions.ts', name: 'addContact', level: 'manager', kinds: ['id', 'obj'], args: () => [W.aranya, { name: 'Tamsin Rao' }], rowsOf: () => [count('contacts')] },
  { file: 'app/clients/actions.ts', name: 'updateContact', level: 'manager', kinds: ['ref', 'id', 'obj'], args: () => [W.aranya, W.aranyaContact, { phone: '0000' }], rowsOf: (a) => [one('contacts', a[1])] },
  { file: 'app/clients/actions.ts', name: 'archiveContact', level: 'manager', kinds: ['ref', 'id'], args: () => [W.aranya, W.aranyaContact], rowsOf: (a) => [one('contacts', a[1])] },
  { file: 'app/clients/actions.ts', name: 'addNote', level: 'manager', kinds: ['id', 'obj'], args: () => [W.aranya, { kind: 'note', body: 'A note nobody may add.', happenedOn: today() }], rowsOf: () => [count('client_notes')] },
  { file: 'app/clients/actions.ts', name: 'archiveNote', level: 'manager', kinds: ['ref', 'id'], args: () => [W.aranya, W.clientNote], rowsOf: (a) => [one('client_notes', a[1])] },
  // ---- Enquiries: Admin and Manager
  { file: 'app/enquiries/actions.ts', name: 'addEnquiry', level: 'manager', kinds: ['obj'], args: () => [{ clientId: W.aranya, title: 'An enquiry nobody may add', categories: ['website'] }], rowsOf: () => [count('enquiries')] },
  { file: 'app/enquiries/actions.ts', name: 'editEnquiry', level: 'manager', kinds: ['id', 'obj'], args: () => [W.openEnquiry, { title: 'Renamed' }], rowsOf: (a) => [one('enquiries', a[0])] },
  { file: 'app/enquiries/actions.ts', name: 'moveEnquiry', level: 'manager', kinds: ['id', 'other'], args: () => [W.openEnquiry, 'discovery'], rowsOf: (a) => [one('enquiries', a[0])] },
  { file: 'app/enquiries/actions.ts', name: 'markLost', level: 'manager', kinds: ['id', 'other'], args: () => [W.openEnquiry, 'Budget went elsewhere.'], rowsOf: (a) => [one('enquiries', a[0])] },
  {
    file: 'app/enquiries/actions.ts', name: 'markWon', level: 'manager', kinds: ['id', 'obj'],
    args: () => [W.openEnquiry, { projectName: 'A project nobody may make', workstreams: [{ category: 'social_media', kind: 'retainer' }], ownerId: W.meera }],
    rowsOf: (a) => [one('enquiries', a[0]), count('projects')],
  },
  { file: 'app/enquiries/actions.ts', name: 'archiveEnquiry', level: 'manager', kinds: ['id'], args: () => [W.openEnquiry], rowsOf: (a) => [one('enquiries', a[0])] },
  { file: 'app/enquiries/actions.ts', name: 'restoreEnquiry', level: 'manager', kinds: ['id'], args: () => [W.leadEnquiry], rowsOf: (a) => [one('enquiries', a[0])] },
  { file: 'app/enquiries/actions.ts', name: 'addEnquiryNote', level: 'manager', kinds: ['id', 'id', 'other'], args: () => [W.loom, W.openEnquiry, 'A note nobody may add.'], rowsOf: () => [count('client_notes')] },
  // ---- A Project: Admin and Manager
  { file: 'app/projects/actions.ts', name: 'setStatus', level: 'manager', kinds: ['id', 'other', 'other'], args: () => [W.p011, 'paused', 'Nobody may pause it.'], rowsOf: (a) => [one('projects', a[0])] },
  { file: 'app/projects/actions.ts', name: 'saveProject', level: 'manager', kinds: ['id', 'obj'], args: () => [W.p011, { name: 'Renamed' }], rowsOf: (a) => [one('projects', a[0])] },
  { file: 'app/projects/actions.ts', name: 'archiveProject', level: 'manager', kinds: ['id'], args: () => [W.p011], rowsOf: (a) => [one('projects', a[0])] },
  { file: 'app/projects/actions.ts', name: 'restoreProject', level: 'manager', kinds: ['id'], args: () => [W.p004], rowsOf: (a) => [one('projects', a[0])] },
  { file: 'app/projects/actions.ts', name: 'setValue', level: 'manager', kinds: ['id', 'other', 'other'], args: () => [W.p011, 100, false], rowsOf: (a) => [one('projects', a[0])] },
  { file: 'app/projects/actions.ts', name: 'addPerson', level: 'manager', kinds: ['id', 'id'], args: () => [W.p011, W.aditi], rowsOf: (a) => [count('project_members', 'project_id = ?', String(a[0]))] },
  { file: 'app/projects/actions.ts', name: 'removePerson', level: 'manager', kinds: ['id', 'id'], args: () => [W.p011, W.farah], rowsOf: (a) => [count('project_members', 'project_id = ?', String(a[0]))] },
  { file: 'app/projects/actions.ts', name: 'setContacts', level: 'manager', kinds: ['id', 'other'], args: () => [W.p011, [W.aranyaContact]], rowsOf: (a) => [count('project_contacts', 'project_id = ?', String(a[0]))] },
  { file: 'app/projects/actions.ts', name: 'addProjectNote', level: 'manager', kinds: ['id', 'obj'], args: () => [W.p011, { kind: 'note', body: 'A note nobody may add.', happenedOn: today() }], rowsOf: () => [count('client_notes')] },
  { file: 'app/projects/actions.ts', name: 'archiveProjectNote', level: 'manager', kinds: ['id'], args: () => [W.projectNote], rowsOf: (a) => [one('client_notes', a[0])] },
  // ---- Workstreams: Admin and Manager, but for three
  { file: WSA, name: 'addWorkstreamTo', level: 'manager', kinds: ['id', 'obj'], args: () => [W.p011, { category: 'campaigns' }], rowsOf: (a) => [count('workstreams', 'project_id = ?', String(a[0]))] },
  { file: WSA, name: 'editWorkstream', level: 'manager', kinds: ['id', 'obj'], args: () => [W.ws011web, { startOn: '2026-01-05' }], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'archiveWorkstreamNow', level: 'manager', kinds: ['id'], args: () => [W.ws011web], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'restoreWorkstreamNow', level: 'manager', kinds: ['id'], args: () => [W.ws011strategy], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'setStageNow', level: 'manager', kinds: ['id', 'id'], args: () => [W.ws011web, W.stage011], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'finishWorkstreamNow', level: 'manager', kinds: ['id'], args: () => [W.ws011web], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'moveCycleStage', level: 'manager', kinds: ['id', 'id'], args: () => [W.cycle011, W.cycleStage], rowsOf: (a) => [one('cycles', a[0])] },
  { file: WSA, name: 'reopenWorkstreamNow', level: 'manager', kinds: ['id'], args: () => [W.ws004], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'blockWorkstreamNow', level: 'manager', kinds: ['id', 'other'], args: () => [W.ws011web, 'Waiting for nobody.'], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'unblockWorkstreamNow', level: 'manager', kinds: ['id'], args: () => [W.ws011brand], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'addStageTo', level: 'manager', kinds: ['id', 'other'], args: () => [W.ws011web, 'A stage nobody may add'], rowsOf: () => [count('workstream_stages')] },
  { file: WSA, name: 'renameStageNow', level: 'manager', kinds: ['id', 'other'], args: () => [W.stage011, 'Renamed'], rowsOf: (a) => [one('workstream_stages', a[0])] },
  { file: WSA, name: 'moveStageTo', level: 'manager', kinds: ['id', 'other'], args: () => [W.stage011, 0], rowsOf: (a) => [one('workstream_stages', a[0])] },
  { file: WSA, name: 'skipStageNow', level: 'manager', kinds: ['id', 'other'], args: () => [W.stage011, true], rowsOf: (a) => [one('workstream_stages', a[0])] },
  { file: WSA, name: 'addMilestoneTo', level: 'manager', kinds: ['id', 'obj'], args: () => [W.ws011web, { name: 'A milestone nobody may add' }], rowsOf: () => [count('milestones')] },
  { file: WSA, name: 'editMilestone', level: 'manager', kinds: ['id', 'obj'], args: () => [W.milestone011, { name: 'Renamed' }], rowsOf: (a) => [one('milestones', a[0])] },
  { file: WSA, name: 'setMilestoneDoneNow', level: 'manager', kinds: ['id', 'other'], args: () => [W.milestone011, true], rowsOf: (a) => [one('milestones', a[0])] },
  { file: WSA, name: 'archiveMilestoneNow', level: 'manager', kinds: ['id'], args: () => [W.milestone011], rowsOf: (a) => [one('milestones', a[0])] },
  {
    file: WSA, name: 'setDeliverableStateNow', level: 'member', kinds: ['id', 'other', 'other'],
    args: () => [W.guidelines, 'internal_review', ''],
    hidden: () => [W.build009, 'internal_review', ''],
    // Zoya works on no Deliverable of SD-26-011, so she moves none of them.
    notHers: () => [W.guidelines, 'internal_review', ''],
    rowsOf: (a) => [one('deliverables', a[0])],
  },
  { file: WSA, name: 'addDeliverableTo', level: 'manager', kinds: ['id', 'obj'], args: () => [W.ws011web, { name: 'A deliverable nobody may add' }], rowsOf: () => [count('deliverables')] },
  { file: WSA, name: 'editDeliverable', level: 'manager', kinds: ['id', 'obj'], args: () => [W.homepage011, { name: 'Renamed' }], rowsOf: (a) => [one('deliverables', a[0])] },
  { file: WSA, name: 'archiveDeliverableNow', level: 'manager', kinds: ['id'], args: () => [W.homepage011], rowsOf: (a) => [one('deliverables', a[0])] },
  { file: WSA, name: 'restoreDeliverableNow', level: 'manager', kinds: ['id'], args: () => [W.stationery], rowsOf: (a) => [one('deliverables', a[0])] },
  {
    file: WSA, name: 'addLinkTo', level: 'member', kinds: ['obj'],
    args: () => [{ projectId: W.p011, label: 'A link', url: 'https://example.com/a' }],
    hidden: () => [{ projectId: W.p009, workstreamId: W.ws009web, label: 'A link nobody may add', url: 'https://example.com/b' }],
    rowsOf: () => [count('links')],
  },
  {
    file: WSA, name: 'archiveLinkNow', level: 'member', kinds: ['id'],
    args: () => [W.link011], hidden: () => [W.link009], notHers: () => [W.link011],
    rowsOf: (a) => [one('links', a[0])],
  },
  { file: WSA, name: 'pauseRetainerNow', level: 'manager', kinds: ['id'], args: () => [W.ret011], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'resumeRetainerNow', level: 'manager', kinds: ['id'], args: () => [W.ret012], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'endRetainerNow', level: 'manager', kinds: ['id'], args: () => [W.ret011], rowsOf: (a) => [one('workstreams', a[0])] },
  { file: WSA, name: 'startNextCycleNow', level: 'manager', kinds: ['id'], args: () => [W.ret011], rowsOf: (a) => [count('cycles', 'workstream_id = ?', String(a[0]))] },
  // ---- Templates: Admin and Manager
  { file: TPL, name: 'setKind', level: 'manager', kinds: ['id', 'other'], args: () => ['website', 'retainer'], rowsOf: () => [["SELECT * FROM templates WHERE category = 'website'"]] },
  { file: TPL, name: 'addStage', level: 'manager', kinds: ['id', 'obj'], args: () => ['website', { name: 'A stage nobody may add' }], rowsOf: () => [count('template_stages')] },
  { file: TPL, name: 'updateStage', level: 'manager', kinds: ['id', 'obj'], args: () => [W.tStage, { name: 'Renamed' }], rowsOf: (a) => [one('template_stages', a[0])] },
  { file: TPL, name: 'moveStage', level: 'manager', kinds: ['id', 'other'], args: () => [W.tStage, 0], rowsOf: (a) => [one('template_stages', a[0])] },
  { file: TPL, name: 'removeStage', level: 'manager', kinds: ['id'], args: () => [W.tStage], rowsOf: (a) => [one('template_stages', a[0])] },
  { file: TPL, name: 'addTask', level: 'manager', kinds: ['id', 'obj'], args: () => ['website', { title: 'A task nobody may add' }], rowsOf: () => [count('template_tasks')] },
  { file: TPL, name: 'updateTask', level: 'manager', kinds: ['id', 'obj'], args: () => [W.tTask, { title: 'Renamed' }], rowsOf: (a) => [one('template_tasks', a[0])] },
  { file: TPL, name: 'removeTask', level: 'manager', kinds: ['id'], args: () => [W.tTask], rowsOf: (a) => [one('template_tasks', a[0])] },
  { file: TPL, name: 'addDeliverable', level: 'manager', kinds: ['id', 'obj'], args: () => ['website', { name: 'A deliverable nobody may add' }], rowsOf: () => [count('template_deliverables')] },
  { file: TPL, name: 'updateDeliverable', level: 'manager', kinds: ['id', 'obj'], args: () => [W.tDeliverable, { name: 'Renamed' }], rowsOf: (a) => [one('template_deliverables', a[0])] },
  { file: TPL, name: 'removeDeliverable', level: 'manager', kinds: ['id'], args: () => [W.tDeliverable], rowsOf: (a) => [one('template_deliverables', a[0])] },
  { file: TPL, name: 'addMilestone', level: 'manager', kinds: ['id', 'obj'], args: () => ['website', { name: 'A milestone nobody may add' }], rowsOf: () => [count('template_milestones')] },
  { file: TPL, name: 'updateMilestone', level: 'manager', kinds: ['id', 'obj'], args: () => [W.tMilestone, { name: 'Renamed' }], rowsOf: (a) => [one('template_milestones', a[0])] },
  { file: TPL, name: 'removeMilestone', level: 'manager', kinds: ['id'], args: () => [W.tMilestone], rowsOf: (a) => [one('template_milestones', a[0])] },
  // ---- Settings and Team: Admin only
  { file: 'app/settings/actions.ts', name: 'setDesignMode', level: 'admin', kinds: ['other'], args: () => ['one'], rowsOf: () => [["SELECT * FROM settings WHERE key = 'design_mode'"]] },
  { file: 'app/settings/actions.ts', name: 'setStudioTheme', level: 'admin', kinds: ['id'], args: () => [W.theme], rowsOf: () => [["SELECT * FROM settings WHERE key = 'studio_theme'"]] },
  {
    file: 'app/settings/actions.ts', name: 'addPerson', level: 'admin', kinds: ['obj'],
    args: () => [{ name: 'Nobody Added', email: 'nobody.added@studio-test.example', job: '', phone: '', level: 'manager', departments: [] }],
    rowsOf: () => [count('users')],
  },
  { file: 'app/settings/actions.ts', name: 'changeLevel', level: 'admin', kinds: ['id', 'other'], args: () => [W.aditi, 'manager'], rowsOf: (a) => [one('users', a[0])] },
  { file: 'app/settings/actions.ts', name: 'setAccess', level: 'admin', kinds: ['id', 'other'], args: () => [W.aditi, false], rowsOf: (a) => [one('users', a[0])] },
  { file: 'app/settings/actions.ts', name: 'resetPassword', level: 'admin', kinds: ['id'], args: () => [W.aditi], rowsOf: (a) => [one('users', a[0]), count('reset_tokens', 'user_id = ?', String(a[0]))] },
  { file: 'app/settings/actions.ts', name: 'setDepartments', level: 'admin', kinds: ['id', 'other'], args: () => [W.aditi, ['marketing', 'development']], rowsOf: (a) => [['SELECT department FROM user_departments WHERE user_id = ? ORDER BY 1', String(a[0])]] },
  { file: 'app/settings/outbox/actions.ts', name: 'sendAgain', level: 'admin', kinds: ['other', 'obj'], form: true, args: () => [null, { id: W.outbox }], rowsOf: () => [one('outbox', W.outbox)] },
  {
    file: 'app/team/actions.ts', name: 'invitePerson', level: 'admin', kinds: ['obj'],
    args: () => [{ name: 'Nobody Invited', email: 'nobody.invited@studio-test.example', job: '', phone: '', level: 'admin', departments: [] }],
    rowsOf: () => [count('users')],
  },
  { file: 'app/team/actions.ts', name: 'changeLevel', level: 'admin', kinds: ['id', 'other'], args: () => [W.zoya, 'admin'], rowsOf: (a) => [one('users', a[0])] },
  { file: 'app/team/actions.ts', name: 'setDepartments', level: 'admin', kinds: ['id', 'other'], args: () => [W.zoya, ['marketing', 'development']], rowsOf: (a) => [['SELECT department FROM user_departments WHERE user_id = ? ORDER BY 1', String(a[0])]] },
  { file: 'app/team/actions.ts', name: 'updateProfile', level: 'admin', kinds: ['id', 'obj'], args: () => [W.ananya, { name: 'Renamed', job: '', phone: '' }], rowsOf: (a) => [one('users', a[0])] },
  { file: 'app/team/actions.ts', name: 'resendInvite', level: 'admin', kinds: ['id'], args: () => [W.aditi], rowsOf: (a) => [count('reset_tokens', 'user_id = ?', String(a[0]))] },
  { file: 'app/team/actions.ts', name: 'cancelInvite', level: 'admin', kinds: ['id'], args: () => [W.aditi], rowsOf: (a) => [one('users', a[0])] },
  // ---- Tasks: any signed-in person, the library deciding
  {
    file: 'app/tasks/actions.ts', name: 'createTask', level: 'member', kinds: ['obj'],
    args: () => [{ workstreamId: W.ws011web, title: 'A task for someone else', assigneeId: W.ananya }],
    hidden: () => [{ workstreamId: W.ws009web, title: 'A task nobody may add', assigneeId: W.zoya }],
    // A Member makes a task only for herself.
    notHers: () => [{ workstreamId: W.ws011web, title: 'A task for someone else', assigneeId: W.ananya }],
    rowsOf: () => [count('tasks')],
  },
  {
    file: 'app/tasks/actions.ts', name: 'updateTask', level: 'member', kinds: ['id', 'obj'],
    args: () => [W.innerPages, { title: 'Renamed' }], own: () => [W.zoyaTask, { title: 'Illustrations for the brand pattern' }],
    hidden: () => [W.bugList, { title: 'Renamed' }], notHers: () => [W.innerPages, { title: 'Renamed' }],
    rowsOf: (a) => [one('tasks', a[0])],
  },
  {
    file: 'app/tasks/actions.ts', name: 'assignTask', level: 'member', kinds: ['id', 'id'],
    args: () => [W.zoyaTask, W.ananya], own: () => [W.zoyaTask, W.zoya],
    hidden: () => [W.bugList, W.zoya], notHers: () => [W.zoyaTask, W.ananya],
    rowsOf: (a) => [one('tasks', a[0])],
  },
  {
    file: 'app/tasks/actions.ts', name: 'setTaskState', level: 'member', kinds: ['id', 'other', 'other'],
    args: () => [W.innerPages, 'in_progress'], own: () => [W.zoyaTask, 'in_progress'],
    hidden: () => [W.bugList, 'in_progress'], notHers: () => [W.innerPages, 'in_progress'],
    rowsOf: (a) => [one('tasks', a[0])],
  },
  {
    file: 'app/tasks/actions.ts', name: 'archiveTask', level: 'member', kinds: ['id'],
    args: () => [W.innerPages], own: () => [W.zoyaTask], hidden: () => [W.bugList], notHers: () => [W.innerPages],
    rowsOf: (a) => [one('tasks', a[0])],
  },
  {
    file: 'app/tasks/actions.ts', name: 'restoreTask', level: 'member', kinds: ['id'],
    args: () => [W.guidelinesTask], own: () => [W.zoyaTask], hidden: () => [W.pointDomain], notHers: () => [W.guidelinesTask],
    rowsOf: (a) => [one('tasks', a[0])],
  },
  {
    file: 'app/tasks/actions.ts', name: 'addBlockedBy', level: 'member', kinds: ['id', 'id'],
    args: () => [W.stationeryTask, W.innerPages], own: () => [W.zoyaTask, W.innerPages],
    hidden: () => [W.crossBrowser, W.bugList], notHers: () => [W.stationeryTask, W.innerPages],
    rowsOf: (a) => [['SELECT blocked_by_id FROM task_blocks WHERE task_id = ? ORDER BY 1', String(a[0])]],
  },
  {
    file: 'app/tasks/actions.ts', name: 'removeBlockedBy', level: 'member', kinds: ['id', 'id'],
    args: () => [W.innerPages, W.stationeryTask], own: () => [W.zoyaTask, W.innerPages],
    hidden: () => [W.bugList, W.crossBrowser], notHers: () => [W.innerPages, W.stationeryTask],
    rowsOf: (a) => [['SELECT blocked_by_id FROM task_blocks WHERE task_id = ? ORDER BY 1', String(a[0])]],
  },
  {
    // A Member comments on any task of her Projects: there is no "not hers" cell.
    file: 'app/tasks/actions.ts', name: 'addComment', level: 'member', kinds: ['id', 'other'],
    args: () => [W.zoyaTask, 'A comment'], hidden: () => [W.bugList, 'A comment nobody may add'],
    rowsOf: () => [count('task_comments')],
  },
  {
    file: 'app/tasks/actions.ts', name: 'editComment', level: 'member', kinds: ['id', 'other'],
    args: () => [W.comment011, 'Rewritten'], hidden: () => [W.comment009, 'Rewritten'], notHers: () => [W.comment011, 'Rewritten'],
    rowsOf: (a) => [one('task_comments', a[0])],
  },
  {
    file: 'app/tasks/actions.ts', name: 'archiveComment', level: 'member', kinds: ['id'],
    args: () => [W.comment011], hidden: () => [W.comment009], notHers: () => [W.comment011],
    rowsOf: (a) => [one('task_comments', a[0])],
  },
  {
    file: 'app/tasks/actions.ts', name: 'addChecklistItem', level: 'member', kinds: ['id', 'other'],
    args: () => [W.innerPages, 'An item'], own: () => [W.zoyaTask, 'An item'],
    hidden: () => [W.bugList, 'An item nobody may add'], notHers: () => [W.innerPages, 'An item nobody may add'],
    rowsOf: () => [count('task_checklist')],
  },
  {
    file: 'app/tasks/actions.ts', name: 'toggleChecklistItem', level: 'member', kinds: ['id', 'other'],
    args: () => [W.item011, true], hidden: () => [W.item009, true], notHers: () => [W.item011, true],
    rowsOf: (a) => [one('task_checklist', a[0])],
  },
  {
    file: 'app/tasks/actions.ts', name: 'removeChecklistItem', level: 'member', kinds: ['id'],
    args: () => [W.item011], hidden: () => [W.item009], notHers: () => [W.item011],
    rowsOf: (a) => [one('task_checklist', a[0])],
  },
  {
    file: 'app/tasks/actions.ts', name: 'addLink', level: 'member', kinds: ['obj'],
    args: () => [{ projectId: W.p011, taskId: W.zoyaTask, label: 'A link', url: 'https://example.com/c' }],
    hidden: () => [{ projectId: W.p009, taskId: W.bugList, label: 'A link nobody may add', url: 'https://example.com/d' }],
    rowsOf: () => [count('links')],
  },
  {
    file: 'app/tasks/actions.ts', name: 'archiveLink', level: 'member', kinds: ['id'],
    args: () => [W.link011], hidden: () => [W.link009], notHers: () => [W.link011],
    rowsOf: (a) => [one('links', a[0])],
  },
  // ---- The caller's own rows only
  { file: 'app/notices/actions.ts', name: 'markAllRead', level: 'self', kinds: [], args: () => [], rowsOf: () => [count('notices', 'read_at IS NULL')] },
  { file: 'app/design/actions.ts', name: 'chooseMyDesign', level: 'self', kinds: ['id'], args: () => ['forest'], rowsOf: () => [['SELECT id, theme FROM users ORDER BY id']] },
]

/** The sign-in, setup, reset, account and sign-out actions: tested by the foundation specs. */
const FOUNDATION: Record<string, string> = {
  'app/sign-in/actions.ts': '01-access, 10-lockout, 13-security',
  'app/setup/actions.ts': '07-setup',
  'app/reset/actions.ts': '09-reset',
  'app/account/actions.ts': '08-account',
  'app/actions.ts': '01-access',
}

// ---------------------------------------------------------------- calling
type Manifest = { node: Record<string, { filename: string; exportedName: string; workers: Record<string, unknown> }> }
const manifest = (): Manifest => JSON.parse(readFileSync(join(APP_DIR, DIST, 'server', 'server-reference-manifest.json'), 'utf8')) as Manifest

/** The page an action is posted to: the first page of the build that holds it. */
function pathOf(file: string): string {
  const page = Object.values(manifest().node).find((v) => v.filename === file)
  const worker = page ? Object.keys(page.workers)[0] : 'app/dashboard/page'
  return worker
    .replace(/^app/, '')
    .replace(/\/page$/, '')
    .replace('[code]', 'SD-26-011')
    .replace('[id]', W.aranya)
    .replace('[category]', 'website') || '/'
}

/** A form action's arguments ([previous state, fields]) as the browser sends them: multipart, the fields as a FormData. */
async function callForm(page: Page, path: string, e: Entry, args: unknown[]): Promise<{ status: number; text: string }> {
  const [prev, fields] = args as [unknown, Record<string, string>]
  // As React's encodeReply writes it: the form's fields first, each named `_1_<name>`, then the arguments as part 0
  // (the server reads the fields as it meets "$K1", so they must come before it; an object would put '0' first).
  const multipart = new FormData()
  for (const [k, v] of Object.entries(fields)) multipart.append(`_1_${k}`, v)
  multipart.append('0', JSON.stringify([prev ?? null, '$K1']))
  const id = Object.entries(manifest().node).find(([, v]) => v.filename === e.file && v.exportedName === e.name)![0]
  const r = await page.request.post(path, { headers: { 'Next-Action': id, Accept: 'text/x-component', Origin: BASE }, multipart })
  return { status: r.status(), text: await r.text() }
}

const label = (e: Entry) => `${e.file} ${e.name}`
async function readRows(qs: Q[]): Promise<unknown[]> {
  const out: unknown[] = []
  for (const [sql, ...p] of qs) out.push(await rows(sql, ...p))
  return out
}

/** The action's own answer in a reply (the row the root's "a" points to), else the whole reply. */
function reply(text: string): string {
  const at = /^0:\{"a":"\$@(\w+)"/m.exec(text)?.[1]
  const line = at ? text.split('\n').find((l) => l.startsWith(`${at}:`)) : undefined
  return line ?? text
}

let base: Record<string, string> = {}
/**
 * Calls one action as `page`'s person and checks the answer and that nothing changed: the action's own rows and the
 * fingerprint of the desk. `answer` is the refusal expected in the reply ('any' for either fixed sentence or an
 * operation's own; null for an action that answers nothing).
 */
async function refused(page: Page, e: Entry, args: unknown[], answer: string | 'refusal' | null, why: string, rowArgs = args): Promise<void> {
  const what = `${label(e)} ${why}`
  const own = rowArgs.length ? e.rowsOf(rowArgs) : e.rowsOf(e.own?.() ?? e.args())
  const before = await readRows(own)
  const r = e.form && Array.isArray(args) && args.length === 2 && typeof args[1] === 'object' && args[1] !== null && !Array.isArray(args[1])
    ? await callForm(page, pathOf(e.file), e, args)
    : await callAction(page, pathOf(e.file), e.file, e.name, args)
  expect(r.status, `${what}: HTTP status`).toBeLessThan(500)
  const said = reply(r.text)
  expect(said, `${what}: no success`).not.toContain('"ok":true')
  if (answer === 'refusal') expect(said, `${what}: a refusal`).toMatch(/"ok":false,"error":"[^"]+"|"error":"[^"]+"/)
  else if (answer) expect(said, `${what}: the answer`).toContain(answer)
  expect(await readRows(own), `${what}: its rows`).toEqual(before)
  expect(await fingerprint(), `${what}: the rest of the desk`).toEqual(base)
}

// ---------------------------------------------------------------- sessions, set-up and tidying
const opened: Page[] = []
const problems: string[] = []
let zoya: Page
let kabir: Page
let ishaan: Page
let meera: Page
let nobody: Page

/** One change Meera makes before the calls, through the actions, and how it is undone. */
async function meeraDoes(path: string, file: string, name: string, args: unknown[]): Promise<string | null> {
  const r = await callAction(meera, path, file, name, args)
  expect(r.text, `set-up: ${file} ${name}`).toContain('"ok":true')
  return /"id":"([^"]+)"/.exec(r.text)?.[1] ?? null
}
const undo: { file: string; name: string; args: () => unknown[] }[] = []

async function setUp(browser: Browser): Promise<void> {
  const open = async (who?: ReturnType<typeof person>) => {
    const p = await newSession(browser, problems, who)
    opened.push(p)
    return p
  }
  zoya = await open(person('member', 'Zoya'))
  kabir = await open(person('manager', 'Kabir'))
  ishaan = await open(person('admin'))
  meera = await open(person('manager', 'Meera'))
  nobody = await open()
  await loadWorld()

  // The precondition every "not found" rests on: Zoya is on SD-26-011 and not on SD-26-009.
  const on = async (code: string) =>
    (await row<{ n: number }>('SELECT count(*)::int AS n FROM project_members m JOIN projects p ON p.id = m.project_id WHERE p.code = ? AND m.user_id = ?', code, W.zoya))!.n
  expect(await on('SD-26-011'), 'Zoya is on SD-26-011').toBe(1)
  expect(await on('SD-26-009'), 'Zoya is not on SD-26-009').toBe(0)

  const P = '/projects/SD-26-011'
  const T = '/tasks'
  const steps: [string, string, string, unknown[], string, unknown[] | ((id: string | null) => unknown[])][] = [
    ['/clients', 'app/clients/actions.ts', 'archiveClient', [W.banyan], 'restoreClient', [W.banyan]],
    ['/enquiries', 'app/enquiries/actions.ts', 'archiveEnquiry', [W.leadEnquiry], 'restoreEnquiry', [W.leadEnquiry]],
    [P, 'app/projects/actions.ts', 'archiveProject', [W.p004], 'restoreProject', [W.p004]],
    [P, WSA, 'archiveWorkstreamNow', [W.ws011strategy], 'restoreWorkstreamNow', [W.ws011strategy]],
    [P, WSA, 'blockWorkstreamNow', [W.ws011brand, 'Waiting for the client’s printer.'], 'unblockWorkstreamNow', [W.ws011brand]],
    [P, WSA, 'archiveDeliverableNow', [W.stationery], 'restoreDeliverableNow', [W.stationery]],
    [P, WSA, 'pauseRetainerNow', [W.ret012], 'resumeRetainerNow', [W.ret012]],
    [T, 'app/tasks/actions.ts', 'archiveTask', [W.guidelinesTask], 'restoreTask', [W.guidelinesTask]],
    [T, 'app/tasks/actions.ts', 'archiveTask', [W.pointDomain], 'restoreTask', [W.pointDomain]],
    [T, 'app/tasks/actions.ts', 'addBlockedBy', [W.innerPages, W.stationeryTask], 'removeBlockedBy', [W.innerPages, W.stationeryTask]],
    [T, 'app/tasks/actions.ts', 'addBlockedBy', [W.bugList, W.crossBrowser], 'removeBlockedBy', [W.bugList, W.crossBrowser]],
  ]
  for (const [path, file, name, args, back, backArgs] of steps) {
    await meeraDoes(path, file, name, args)
    undo.push({ file, name: back, args: () => (typeof backArgs === 'function' ? backArgs(null) : backArgs) })
  }
  W.clientNote = (await meeraDoes('/clients', 'app/clients/actions.ts', 'addNote', [W.aranya, { kind: 'note', body: 'Spec 41: a note to refuse.', happenedOn: today() }]))!
  undo.push({ file: 'app/clients/actions.ts', name: 'archiveNote', args: () => [W.aranya, W.clientNote] })
  W.projectNote = (await meeraDoes(P, 'app/projects/actions.ts', 'addProjectNote', [W.p011, { kind: 'note', body: 'Spec 41: a project note to refuse.', happenedOn: today() }]))!
  undo.push({ file: 'app/projects/actions.ts', name: 'archiveProjectNote', args: () => [W.projectNote] })
  W.comment011 = (await meeraDoes(T, 'app/tasks/actions.ts', 'addComment', [W.innerPages, 'Spec 41: a comment Zoya may not change.']))!
  undo.push({ file: 'app/tasks/actions.ts', name: 'archiveComment', args: () => [W.comment011] })
  W.item011 = (await meeraDoes(T, 'app/tasks/actions.ts', 'addChecklistItem', [W.innerPages, 'Spec 41: an item Zoya may not tick']))!
  undo.push({ file: 'app/tasks/actions.ts', name: 'removeChecklistItem', args: () => [W.item011] })
  W.item009 = (await meeraDoes(T, 'app/tasks/actions.ts', 'addChecklistItem', [W.bugList, 'Spec 41: an item Zoya never sees']))!
  undo.push({ file: 'app/tasks/actions.ts', name: 'removeChecklistItem', args: () => [W.item009] })
  W.link009 = (await meeraDoes(P, WSA, 'addLinkTo', [{ projectId: W.p009, taskId: W.bugList, label: 'Spec 41: a link Zoya never sees', url: 'https://example.com/spec-41' }]))!
  undo.push({ file: WSA, name: 'archiveLinkNow', args: () => [W.link009] })
  // An email of the outbox for "Send again". On a fresh desk there is none yet: Ishaan sends Aditi Bose's invitation
  // again, which holds one (no email service is set up).
  if (!(await row('SELECT id FROM outbox LIMIT 1'))) {
    expect((await callAction(ishaan, '/team', 'app/team/actions.ts', 'resendInvite', [W.aditi])).text, 'set-up: an email').toContain('"ok":true')
  }
  W.outbox = await idOf('an email in the outbox', 'SELECT id FROM outbox ORDER BY id LIMIT 1')
  for (const [k, v] of Object.entries(W)) expect(v, `set-up: ${k}`).toBeTruthy()
  base = await fingerprint()
}

async function tidyUp(): Promise<void> {
  const failed: string[] = []
  for (const u of undo.reverse()) {
    const r = await callAction(meera, '/tasks', u.file, u.name, u.args())
    if (!r.text.includes('"ok":true')) failed.push(`${u.file} ${u.name}: ${r.text.slice(0, 200)}`)
  }
  for (const p of opened) await p.context().close()
  expect(failed, 'tidying up').toEqual([])
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000)
  await setUp(browser)
})
test.afterAll(async () => {
  test.setTimeout(120_000)
  await tidyUp()
  expect([...new Set(problems)], 'page errors, console errors or 5xx answers in the shared sessions').toEqual([])
})

// ---------------------------------------------------------------- the tests
/** Every exported function of a 'use server' file under app/, read from the source. */
function sourceActions(): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.tsx?$/.test(f)) {
        const text = readFileSync(p, 'utf8')
        if (!/^\s*(\/\/[^\n]*\n\s*)*['"]use server['"]/.test(text)) continue
        for (const m of text.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)/gm)) out.push(`${relative(ROOT, p)} ${m[1]}`)
        for (const m of text.matchAll(/^export\s+const\s+(\w+)\s*=/gm)) out.push(`${relative(ROOT, p)} ${m[1]}`)
      }
    }
  }
  walk(join(ROOT, 'app'))
  return out.sort()
}

test('coverage: every action in the build and in the source is in the table, and the table names nothing else', async () => {
  const built = Object.values(manifest().node).map((v) => `${v.filename} ${v.exportedName}`).sort()
  const tabled = TABLE.map(label)
  const isFoundation = (a: string) => Object.keys(FOUNDATION).some((f) => a.startsWith(`${f} `))
  // Every action of the build is in the table or in a foundation file.
  expect(built.filter((a) => !tabled.includes(a) && !isFoundation(a)), 'actions in the build but not in the table').toEqual([])
  // The table names only actions the build has, once each.
  expect(tabled.filter((a) => !built.includes(a)), 'table rows the build does not have').toEqual([])
  expect(tabled.filter((a, i) => tabled.indexOf(a) !== i), 'table rows named twice').toEqual([])
  // Every exported action in the source is in the build, else named here as "not in the build".
  const notBuilt = sourceActions().filter((a) => !built.includes(a))
  expect(notBuilt, 'exported actions not in the build').toEqual([])
  // Each foundation file has actions in the build, and the specs named for it exist.
  const specs = readdirSync(join(ROOT, 'tests', 'e2e'))
  for (const [file, by] of Object.entries(FOUNDATION)) {
    expect(built.some((a) => a.startsWith(`${file} `)), `${file} has actions in the build`).toBe(true)
    for (const name of by.split(', ')) expect(specs.filter((f) => f === `${name}.spec.ts`), `${file}: the spec ${name}`).toHaveLength(1)
  }
  // The table agrees with each action's own Level check (actionUser('admin', ...) in its source).
  for (const e of TABLE) {
    const text = readFileSync(join(ROOT, e.file), 'utf8')
    const body = text.slice(text.search(new RegExp(`export async function ${e.name}\\(`)))
    const asked = /actionUser\(([^)]*)\)/.exec(body)![1].replace(/['"\s]/g, '')
    const want = { admin: 'admin', manager: 'admin,manager', member: '', self: '' }[e.level]
    expect(asked, `${label(e)}: the Levels its actionUser( names`).toBe(want)
  }
})

test('a Member is refused every action of Admin and Manager, with valid arguments, and nothing changes', async () => {
  test.setTimeout(240_000)
  for (const e of TABLE.filter((x) => x.level === 'admin' || x.level === 'manager')) await refused(zoya, e, e.args(), NO, 'as Zoya')
})

test('a Manager is refused every Admin-only action, and nothing changes', async () => {
  test.setTimeout(120_000)
  for (const e of TABLE.filter((x) => x.level === 'admin')) await refused(kabir, e, e.args(), NO, 'as Kabir')
})

test('a Member calling her own actions on SD-26-009, which she is not on, is told it was not found', async () => {
  test.setTimeout(120_000)
  const member = TABLE.filter((x) => x.level === 'member')
  for (const e of member) {
    expect(e.hidden, `${label(e)} has ids from SD-26-009`).toBeTruthy()
    await refused(zoya, e, e.hidden!(), GONE, 'as Zoya on SD-26-009')
  }
})

test('a Member calling her own actions on what is not hers on SD-26-011 is told she cannot', async () => {
  test.setTimeout(120_000)
  const cells = TABLE.filter((x) => x.notHers)
  // The cells of memberMay that can refuse a Member on her own Project: every Member action but adding a comment or a link.
  expect(TABLE.filter((x) => x.level === 'member' && !x.notHers).map((x) => x.name).sort()).toEqual(['addComment', 'addLink', 'addLinkTo'])
  for (const e of cells) await refused(zoya, e, e.notHers!(), NO, 'as Zoya on SD-26-011, not hers')
})

test('with no session every action is refused and nothing changes', async () => {
  test.setTimeout(240_000)
  for (const e of TABLE) await refused(nobody, e, e.args(), e.name === 'markAllRead' ? null : NO, 'with no session')
})

// Wrong-shaped arguments: one test per action file, each call as the lowest Level its action allows.
const SHAPES: Record<'id' | 'obj', unknown[]> = {
  id: [5, null, {}, [], 'x'.repeat(5000)],
  obj: ['text', null, []],
}
for (const file of [...new Set(TABLE.map((e) => e.file))]) {
  test(`wrong-shaped arguments to ${file} are refused below 500 and change nothing`, async () => {
    test.setTimeout(240_000)
    const callers: Record<Entry['level'], Page> = { admin: ishaan, manager: kabir, member: zoya, self: zoya }
    // Every call is made and every failure listed together; after one, the fingerprint is read afresh so the next
    // call is judged on its own.
    const failures: string[] = []
    const call = async (e: Entry, args: unknown[], why: string, valid: unknown[]) => {
      try {
        await refused(callers[e.level], e, args, 'refusal', why, valid)
      } catch (error) {
        failures.push(String((error as Error).message).split('\n')[0])
        base = await fingerprint()
      }
    }
    for (const e of TABLE.filter((x) => x.file === file)) {
      if (e.kinds.length === 0) continue
      const valid = e.own?.() ?? e.args()
      await call(e, [], 'with no arguments', valid)
      for (const [i, kind] of e.kinds.entries()) {
        if (kind !== 'id' && kind !== 'obj') continue
        for (const bad of SHAPES[kind]) {
          const args = valid.map((v, j) => (j === i ? bad : v))
          await call(e, args, `with ${JSON.stringify(bad)?.slice(0, 12)} as argument ${i + 1}`, valid)
        }
      }
    }
    expect(failures).toEqual([])
  })
}
