// Enquiries: a request for work that has not been agreed. It ends Won (which makes the Project and its Workstreams in
// one step) or Lost. Reads narrow to what the viewer may see; operations check can() first, validate, write inside
// tx(), record the change, and answer a Result (a refusal never throws).
//   const rows = await listEnquiries(viewer, { stage: 'proposal_sent' })
//   const won = await winEnquiry(actor, id, { projectName: 'Clinic site', workstreams: [{ category: 'website', kind: 'fixed' }] })
// Money goes through lib/money.ts only: no amount is read or written here, so a list or a detail carries none.
import { z } from 'zod'
import { all, get, newId, now, run, tx } from '@/lib/db'
import { can } from '@/lib/access'
import { audit, record } from '@/lib/audit'
import { CATEGORIES, ENQUIRY_STAGES, ENQUIRY_STAGES_LABEL, WORKSTREAM_KINDS, type Category, type EnquiryStage } from '@/lib/domain'
import { today } from '@/lib/format'
import { carryValue, expectedValues, setExpectedValue } from '@/lib/money'
import { createProject } from '@/lib/projects'
import { addWorkstream } from '@/lib/workstreams'
import type { Enquiry, Result, User } from '@/lib/types'

const NO = 'You cannot do that.'
const GONE = 'That was not found.'
const CLOSED = 'This enquiry is already closed.'
const WON_FIXED = 'A won enquiry cannot be changed.'
const ARCHIVED = 'Restore the enquiry first.'
const BAD_DATE = 'Give the date as YYYY-MM-DD.'
const OPEN_STAGES: readonly EnquiryStage[] = ['new', 'discovery', 'proposal_sent']

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const isOpen = (stage: EnquiryStage) => OPEN_STAGES.includes(stage)

/** An error thrown inside a tx() (so the transaction rolls back) becomes the Result the caller answers. */
class Refused extends Error {}
function thrownAsFailure(error: unknown): { ok: false; error: string } {
  if (error instanceof Refused) return fail(error.message)
  throw error
}

// --- Reads -----------------------------------------------------------------------------------------------------

export type EnquiryRow = {
  id: string
  title: string
  client_id: string
  client_name: string
  stage: EnquiryStage
  categories: Category[]
  owner_name: string | null
  received_on: string
  proposal_sent_on: string | null
  decided_on: string | null
  lost_reason: string | null
  project_code: string | null
  project_name: string | null
  source: string | null
  description: string | null
  archived_at: string | null
}

async function categoriesOf(ids: string[]): Promise<Map<string, Category[]>> {
  const out = new Map<string, Category[]>()
  if (ids.length === 0) return out
  const rows = await all<{ enquiry_id: string; category: Category }>(
    "SELECT enquiry_id, category FROM enquiry_categories WHERE enquiry_id = ANY(string_to_array(?, ','))",
    ids.join(','),
  )
  for (const r of rows) out.set(r.enquiry_id, [...(out.get(r.enquiry_id) ?? []), r.category])
  for (const [id, list] of out) out.set(id, CATEGORIES.filter((c) => list.includes(c)))
  return out
}

/** Enquiries, newest received first; archived ones only when asked. `q` matches part of the title or the Client's
 * name, in any case. Empty for a Level that may not see Enquiries. */
export async function listEnquiries(
  viewer: User,
  opts: { stage?: EnquiryStage; clientId?: string; archived?: boolean; q?: string } = {},
): Promise<EnquiryRow[]> {
  if (!can(viewer, 'enquiry.view')) return []
  const q = (opts.q ?? '').trim().toLowerCase()
  const rows = await all<Omit<EnquiryRow, 'categories'>>(
    `SELECT e.id, e.title, e.client_id, c.name AS client_name, e.stage, u.name AS owner_name, e.received_on,
            e.proposal_sent_on, e.decided_on, e.lost_reason, p.code AS project_code, p.name AS project_name,
            e.source, e.description, e.archived_at
       FROM enquiries e
       JOIN clients c ON c.id = e.client_id
       LEFT JOIN users u ON u.id = e.owner_id
       LEFT JOIN projects p ON p.enquiry_id = e.id
      WHERE ${opts.archived ? 'e.archived_at IS NOT NULL' : 'e.archived_at IS NULL'}
        AND (? = '' OR e.stage = ?) AND (? = '' OR e.client_id = ?)
        AND (? = '' OR position(? in lower(e.title)) > 0 OR position(? in lower(c.name)) > 0)
      ORDER BY e.received_on DESC, e.id`,
    opts.stage ?? '', opts.stage ?? '', opts.clientId ?? '', opts.clientId ?? '', q, q, q,
  )
  const cats = await categoriesOf(rows.map((r) => r.id))
  return rows.map((r) => ({ ...r, categories: cats.get(r.id) ?? [] }))
}

export type EnquiryDetail = Omit<Enquiry, 'created_by'> & {
  client_name: string
  owner_name: string | null
  contact_name: string | null
  contact_title: string | null
  categories: Category[]
  project_id: string | null
  project_code: string | null
  project_name: string | null
}

/** One Enquiry, or null when it is missing or the viewer may not see Enquiries. Carries no amount: ask lib/money.ts. */
export async function enquiryDetail(viewer: User, id: string): Promise<EnquiryDetail | null> {
  if (!can(viewer, 'enquiry.view')) return null
  const row = await get<Omit<EnquiryDetail, 'categories'>>(
    `SELECT e.id, e.client_id, e.title, e.description, e.source, e.stage, e.owner_id, e.contact_id, e.received_on,
            e.proposal_sent_on, e.decided_on, e.lost_reason, e.created_at, e.archived_at,
            c.name AS client_name, u.name AS owner_name, k.name AS contact_name, k.title AS contact_title,
            p.id AS project_id, p.code AS project_code, p.name AS project_name
       FROM enquiries e
       JOIN clients c ON c.id = e.client_id
       LEFT JOIN users u ON u.id = e.owner_id
       LEFT JOIN contacts k ON k.id = e.contact_id
       LEFT JOIN projects p ON p.enquiry_id = e.id
      WHERE e.id = ?`,
    id,
  )
  if (!row) return null
  return { ...row, categories: (await categoriesOf([id])).get(id) ?? [] }
}

// --- Validation helpers ----------------------------------------------------------------------------------------

const text = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .transform((s) => (s === '' ? null : s))
    .nullish()

const DAY = z
  .string({ error: BAD_DATE })
  .regex(/^\d{4}-\d{2}-\d{2}$/, BAD_DATE)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), BAD_DATE)

const AMOUNT = z.number({ error: 'Write the amount in whole rupees.' }).int('Write the amount in whole rupees.').min(0, 'Write the amount in whole rupees.').nullable()
const CATEGORY_LIST = z.array(z.enum(CATEGORIES, { error: 'Choose a category from the list.' })).min(1, 'Choose at least one category.')
const ID = z.string().trim().min(1).nullish()

function firstError(error: z.ZodError): string {
  const bad = error.issues[0]
  if (bad?.path[0] === 'categories' && bad.code === 'invalid_type') return 'Choose at least one category.'
  return bad?.message && bad.message !== 'Invalid input' ? bad.message : 'Check the details and try again.'
}

async function personOk(userId: string): Promise<boolean> {
  return !!(await get("SELECT 1 AS one FROM users WHERE id = ? AND active = 1 AND level <> 'client'", userId))
}

async function contactOk(contactId: string, clientId: string): Promise<boolean> {
  return !!(await get('SELECT 1 AS one FROM contacts WHERE id = ? AND client_id = ? AND archived_at IS NULL', contactId, clientId))
}

type Stored = { id: string; client_id: string; title: string; stage: EnquiryStage; archived_at: string | null; owner_id: string | null }

/** The Enquiry, locked for this transaction; undefined for anything but an id (a tampered call may send anything). */
const stored = async (id: string): Promise<Stored | undefined> =>
  typeof id === 'string' ? get<Stored>('SELECT id, client_id, title, stage, archived_at, owner_id FROM enquiries WHERE id = ? FOR UPDATE', id) : undefined

const stageSubject = (e: Stored) => ({ subject: { type: 'enquiry', id: e.id } as const, clientId: e.client_id })

async function writeCategories(enquiryId: string, categories: Category[]): Promise<void> {
  await run('DELETE FROM enquiry_categories WHERE enquiry_id = ?', enquiryId)
  for (const c of new Set(categories)) await run('INSERT INTO enquiry_categories (enquiry_id, category) VALUES (?, ?)', enquiryId, c)
}

// --- Enquiries -------------------------------------------------------------------------------------------------

const fields = {
  description: text(5000, 'Description'),
  source: text(300, 'Source'),
  expectedValue: AMOUNT.optional(),
  expectedMonthly: z.boolean().optional(),
  ownerId: ID,
  contactId: ID,
  receivedOn: DAY.optional(),
}
const createSchema = z.object({
  clientId: z.string().trim().min(1, GONE),
  title: z.string({ error: 'A title is needed.' }).trim().min(1, 'A title is needed.').max(200, 'The title must be 200 characters or fewer.'),
  categories: CATEGORY_LIST,
  ...fields,
})
export type CreateEnquiryInput = z.input<typeof createSchema>

export async function createEnquiry(actor: User, input: CreateEnquiryInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'enquiry.edit')) return fail(NO)
  const parsed = createSchema.safeParse(input)
  if (!parsed.success) return fail(firstError(parsed.error))
  const v = parsed.data
  const hasValue = v.expectedValue !== undefined || v.expectedMonthly !== undefined
  if (hasValue && !can(actor, 'money.edit')) return fail(NO)
  return tx(async () => {
    const client = await get<{ id: string }>('SELECT id FROM clients WHERE id = ? AND archived_at IS NULL', v.clientId)
    if (!client) return fail(GONE)
    if (v.contactId && !(await contactOk(v.contactId, v.clientId))) return fail('Choose a contact of this client.')
    if (v.ownerId && !(await personOk(v.ownerId))) return fail('Choose an active Admin, Manager or Member as the owner.')
    const id = newId()
    await run(
      `INSERT INTO enquiries (id, client_id, title, description, source, owner_id, contact_id, received_on, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, v.clientId, v.title, v.description ?? null, v.source ?? null, v.ownerId ?? null, v.contactId ?? null,
      v.receivedOn ?? today(), actor.id, now(),
    )
    await writeCategories(id, v.categories)
    if (hasValue) {
      const set = await setExpectedValue(actor, id, v.expectedValue ?? null, v.expectedMonthly)
      if (!set.ok) throw new Refused(set.error)
    }
    await record(actor, { kind: 'other', what: 'Added an enquiry', detail: v.title, subject: { type: 'enquiry', id }, clientId: v.clientId })
    return { ok: true as const, data: { id } }
  }).catch(thrownAsFailure)
}

const updateSchema = z.object({
  title: createSchema.shape.title.optional(),
  categories: CATEGORY_LIST.optional(),
  ...fields,
})
export type UpdateEnquiryInput = z.input<typeof updateSchema>

const COLUMN_OF = {
  title: 'title', description: 'description', source: 'source', ownerId: 'owner_id', contactId: 'contact_id', receivedOn: 'received_on',
} as const

/** Changes only the fields given. The Expected value goes through lib/money.ts. A Won Enquiry cannot be changed. */
export async function updateEnquiry(actor: User, id: string, patch: UpdateEnquiryInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'enquiry.edit')) return fail(NO)
  const parsed = updateSchema.safeParse(patch)
  if (!parsed.success) return fail(firstError(parsed.error))
  const v = parsed.data as Record<string, unknown>
  const given = (k: string) => k in patch && v[k] !== undefined
  const touchesValue = given('expectedValue') || given('expectedMonthly')
  if (touchesValue && !can(actor, 'money.edit')) return fail(NO)
  return tx(async () => {
    const e = await stored(id)
    if (!e) return fail(GONE)
    if (e.stage === 'won') return fail(WON_FIXED)
    if (e.archived_at) return fail(ARCHIVED)
    if (given('contactId') && v.contactId && !(await contactOk(String(v.contactId), e.client_id))) return fail('Choose a contact of this client.')
    if (given('ownerId') && v.ownerId && !(await personOk(String(v.ownerId)))) return fail('Choose an active Admin, Manager or Member as the owner.')
    const sets: string[] = []
    const params: (string | null)[] = []
    for (const key of Object.keys(COLUMN_OF) as (keyof typeof COLUMN_OF)[]) {
      if (!given(key)) continue
      if ((key === 'title' || key === 'receivedOn') && v[key] === null) continue
      sets.push(`${COLUMN_OF[key]} = ?`)
      params.push((v[key] as string | null | undefined) ?? null)
    }
    if (sets.length > 0) await run(`UPDATE enquiries SET ${sets.join(', ')} WHERE id = ?`, ...params, id)
    if (given('categories')) await writeCategories(id, v.categories as Category[])
    if (touchesValue) {
      const current = (await expectedValues(actor, [id])).get(id)
      const amount = given('expectedValue') ? (v.expectedValue as number | null) : (current?.amount ?? null)
      const set = await setExpectedValue(actor, id, amount, given('expectedMonthly') ? (v.expectedMonthly as boolean) : undefined)
      if (!set.ok) throw new Refused(set.error)
    }
    if (given('ownerId') && (v.ownerId ?? null) !== e.owner_id) {
      const nameOf = async (uid: string | null) => (uid ? ((await get<{ name: string }>('SELECT name FROM users WHERE id = ?', uid))?.name ?? null) : null)
      await record(actor, { kind: 'assignment', what: 'Changed the owner of an enquiry', detail: e.title, from: await nameOf(e.owner_id), to: await nameOf((v.ownerId as string | null) ?? null), ...stageSubject(e) })
    }
    if (sets.length > 0 || given('categories')) await audit(actor, 'Changed an enquiry', e.title)
    return { ok: true as const, data: { id } }
  }).catch(thrownAsFailure)
}

// --- Stages ----------------------------------------------------------------------------------------------------

/** Free movement among New, Discovery and Proposal sent. Won and Lost have their own steps. */
export async function setEnquiryStage(actor: User, id: string, stage: EnquiryStage): Promise<Result<{ id: string }>> {
  if (!can(actor, 'enquiry.edit')) return fail(NO)
  if (!ENQUIRY_STAGES.includes(stage)) return fail('Choose a stage from the list.')
  return tx(async () => {
    const e = await stored(id)
    if (!e) return fail(GONE)
    if (e.stage === 'won') return fail(WON_FIXED)
    if (stage === 'won') return fail('Use "Mark as Won" to create the project.')
    if (stage === 'lost') return fail('Give a reason with "Mark as Lost".')
    if (e.archived_at) return fail(ARCHIVED)
    if (e.stage === stage) return { ok: true as const, data: { id } }
    const day = today()
    await run(
      `UPDATE enquiries SET stage = ?,
              proposal_sent_on = CASE WHEN ? = 'proposal_sent' AND proposal_sent_on IS NULL THEN ? ELSE proposal_sent_on END,
              decided_on = CASE WHEN stage = 'lost' THEN NULL ELSE decided_on END,
              lost_reason = CASE WHEN stage = 'lost' THEN NULL ELSE lost_reason END
        WHERE id = ?`,
      stage, stage, day, id,
    )
    await record(actor, { kind: 'stage', what: 'Moved the enquiry', detail: e.title, from: ENQUIRY_STAGES_LABEL[e.stage], to: ENQUIRY_STAGES_LABEL[stage], ...stageSubject(e) })
    return { ok: true as const, data: { id } }
  })
}

const reasonSchema = z.string({ error: 'Give a reason of 3 to 500 characters.' }).trim().min(3, 'Give a reason of 3 to 500 characters.').max(500, 'Give a reason of 3 to 500 characters.')

export async function loseEnquiry(actor: User, id: string, reason: string, on = today()): Promise<Result<{ id: string }>> {
  if (!can(actor, 'enquiry.edit')) return fail(NO)
  const parsed = reasonSchema.safeParse(reason)
  if (!parsed.success) return fail(firstError(parsed.error))
  const day = DAY.safeParse(on)
  if (!day.success) return fail(BAD_DATE)
  return tx(async () => {
    const e = await stored(id)
    if (!e) return fail(GONE)
    if (e.stage === 'won') return fail(WON_FIXED)
    if (!isOpen(e.stage)) return fail(CLOSED)
    if (e.archived_at) return fail(ARCHIVED)
    await run("UPDATE enquiries SET stage = 'lost', decided_on = ?, lost_reason = ? WHERE id = ?", day.data, parsed.data, id)
    await record(actor, { kind: 'stage', what: 'Marked the enquiry Lost', detail: parsed.data, from: ENQUIRY_STAGES_LABEL[e.stage], to: ENQUIRY_STAGES_LABEL.lost, ...stageSubject(e) })
    return { ok: true as const, data: { id } }
  })
}

const winSchema = z.object({
  projectName: z.string({ error: 'Give the project a name.' }).trim().min(1, 'Give the project a name.').max(200, 'Keep the name under 200 characters.'),
  workstreams: z
    .array(z.object({ category: z.enum(CATEGORIES, { error: 'Choose a category from the list.' }), kind: z.enum(WORKSTREAM_KINDS, { error: 'Choose Fixed-scope or Retainer.' }).optional() }))
    .min(1, 'Choose at least one workstream.'),
  agreedValue: AMOUNT.optional(),
  agreedMonthly: z.boolean().optional(),
  ownerId: ID,
  startOn: DAY.nullish(),
  dueOn: DAY.nullish(),
})
export type WinEnquiryInput = z.input<typeof winSchema>

/**
 * Won: marks the Enquiry Won and makes its Project, the Agreed value and every Workstream in one transaction. Any
 * failure inside (createProject, carryValue and addWorkstream answer a failure instead of throwing) is thrown so the
 * transaction rolls back whole, then caught outside and answered as a failure: the Enquiry stays open, no Project exists.
 */
export async function winEnquiry(actor: User, id: string, input: WinEnquiryInput, on = today()): Promise<Result<{ projectId: string; code: string }>> {
  if (!can(actor, 'enquiry.edit') || !can(actor, 'project.create')) return fail(NO)
  const parsed = winSchema.safeParse(input)
  if (!parsed.success) return fail(firstError(parsed.error))
  const v = parsed.data
  const seen = new Set<Category>()
  for (const w of v.workstreams) {
    if (seen.has(w.category)) return fail('Each category can have only one workstream.')
    seen.add(w.category)
  }
  const day = DAY.safeParse(on)
  if (!day.success) return fail(BAD_DATE)
  const ok = <T>(r: Result<T>): T => {
    if (!r.ok) throw new Refused(r.error)
    return r.data
  }
  try {
    const made = await tx(async () => {
      const e = await stored(id)
      if (!e) throw new Refused(GONE)
      if (!isOpen(e.stage)) throw new Refused(CLOSED)
      if (e.archived_at) throw new Refused(ARCHIVED)
      await run("UPDATE enquiries SET stage = 'won', decided_on = ? WHERE id = ?", day.data, id)
      // A Project always starts with an owner: the one chosen, else the Enquiry's owner while they still work here,
      // else whoever marked it Won.
      const ownerId = v.ownerId ?? (e.owner_id && (await personOk(e.owner_id)) ? e.owner_id : actor.id)
      const project = ok(
        await createProject(actor, { clientId: e.client_id, enquiryId: id, name: v.projectName, ownerId, startOn: v.startOn ?? undefined, dueOn: v.dueOn ?? undefined }, day.data),
      )
      ok(await carryValue(actor, id, project.id, v.agreedValue, v.agreedMonthly))
      // Each Workstream starts with the Project (decision 30), on its Start date even when that is in an earlier month.
      const startOn = v.startOn ?? day.data
      for (const w of v.workstreams) ok(await addWorkstream(actor, project.id, { category: w.category, kind: w.kind, startOn }, day.data))
      await record(actor, {
        kind: 'stage', what: 'Marked the enquiry Won', detail: `${project.code} ${v.projectName}`,
        from: ENQUIRY_STAGES_LABEL[e.stage], to: ENQUIRY_STAGES_LABEL.won, projectId: project.id, ...stageSubject(e),
      })
      return { projectId: project.id, code: project.code }
    })
    return { ok: true, data: made }
  } catch (error) {
    return thrownAsFailure(error)
  }
}

// --- Archive ---------------------------------------------------------------------------------------------------

export async function archiveEnquiry(actor: User, id: string): Promise<Result<{ id: string }>> {
  if (!can(actor, 'enquiry.edit')) return fail(NO)
  return tx(async () => {
    const e = await stored(id)
    if (!e) return fail(GONE)
    if (e.stage === 'won') return fail('Archive the project instead.')
    if (!e.archived_at) {
      await run('UPDATE enquiries SET archived_at = ? WHERE id = ?', now(), id)
      await audit(actor, 'Archived an enquiry', e.title)
    }
    return { ok: true as const, data: { id } }
  })
}

export async function restoreEnquiry(actor: User, id: string): Promise<Result<{ id: string }>> {
  if (!can(actor, 'enquiry.edit')) return fail(NO)
  return tx(async () => {
    const e = await stored(id)
    if (!e) return fail(GONE)
    if (e.archived_at) {
      await run('UPDATE enquiries SET archived_at = NULL WHERE id = ?', id)
      await audit(actor, 'Restored an enquiry', e.title)
    }
    return { ok: true as const, data: { id } }
  })
}
