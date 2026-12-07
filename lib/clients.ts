// Clients, their Contacts and the notes log. Reads narrow to what the viewer may see; operations check can() first,
// validate, write inside tx(), record the change, and answer a Result (a refusal never throws).
//   const rows = await listClients(viewer, { q: 'kaveri' })
//   const made = await createClient(actor, { name: 'Kaveri Estates', ownerId })
// Client status is worked out from the Client's Projects and is never stored. No money is read or written here.
import { z } from 'zod'
import { all, get, newId, now, run, tx } from '@/lib/db'
import { can } from '@/lib/access'
import { audit, record } from '@/lib/audit'
import { NOTE_KINDS, type EnquiryStage, type NoteKind, type ProjectStatus } from '@/lib/domain'
import type { Client, ClientNote, Contact, Result, User } from '@/lib/types'

export type ClientStatus = 'prospect' | 'active' | 'past'

const NO = 'You cannot do that.'
const GONE = 'That was not found.'

/** Prospect (no Project yet), Active (a Project is Active or Paused) or Past (every Project is finished).
 * Archived Projects are passed in too and count by their status. */
export function clientStatus(statuses: ProjectStatus[]): ClientStatus {
  if (statuses.length === 0) return 'prospect'
  return statuses.some((s) => s === 'active' || s === 'paused') ? 'active' : 'past'
}

const CLIENT_COLUMNS =
  'c.id, c.name, c.legal_name, c.website, c.industry, c.city, c.billing_address, c.gstin, c.how_found, c.about, c.owner_id, c.created_by, c.created_at, c.archived_at'

async function statusesOf(clientId: string): Promise<ProjectStatus[]> {
  const rows = await all<{ status: ProjectStatus }>('SELECT status FROM projects WHERE client_id = ?', clientId)
  return rows.map((r) => r.status)
}

// --- Reads -----------------------------------------------------------------------------------------------------

export type ClientRow = {
  id: string
  name: string
  status: ClientStatus
  owner_name: string | null
  industry: string | null
  city: string | null
  primary_contact: string | null
  primary_contact_title: string | null
  open_enquiries: number
  projects: number
  archived_at: string | null
  owner_id: string | null
  /** Who looks after the Client: its owner; else the Manager of its latest live Project (Active or Paused first);
   * else the owner of its newest Enquiry; else nobody. */
  manager_id: string | null
  manager_name: string | null
}

/** Clients by name; archived ones only when asked. `q` matches part of the name, legal name or city, or the name of
 * one of its Contacts, in any case. */
export async function listClients(viewer: User, opts: { archived?: boolean; q?: string } = {}): Promise<ClientRow[]> {
  if (!can(viewer, 'client.view')) return []
  const q = (opts.q ?? '').trim().toLowerCase()
  const rows = await all<{
    id: string
    name: string
    owner_name: string | null
    owner_id: string | null
    industry: string | null
    city: string | null
    primary_contact: string | null
    primary_contact_title: string | null
    open_enquiries: number | string
    projects: number | string
    archived_at: string | null
  }>(
    `SELECT c.id, c.name, c.archived_at, c.owner_id, c.industry, c.city, u.name AS owner_name,
            (SELECT k.name FROM contacts k WHERE k.client_id = c.id AND k.is_primary = 1 AND k.archived_at IS NULL
              ORDER BY k.created_at LIMIT 1) AS primary_contact,
            (SELECT k.title FROM contacts k WHERE k.client_id = c.id AND k.is_primary = 1 AND k.archived_at IS NULL
              ORDER BY k.created_at LIMIT 1) AS primary_contact_title,
            (SELECT COUNT(*) FROM enquiries e WHERE e.client_id = c.id AND e.archived_at IS NULL
                AND e.stage NOT IN ('won', 'lost')) AS open_enquiries,
            (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id AND p.archived_at IS NULL) AS projects
       FROM clients c LEFT JOIN users u ON u.id = c.owner_id
      WHERE ${opts.archived ? 'c.archived_at IS NOT NULL' : 'c.archived_at IS NULL'}
        AND (? = '' OR position(? in lower(c.name)) > 0 OR position(? in lower(COALESCE(c.legal_name, ''))) > 0
             OR position(? in lower(COALESCE(c.city, ''))) > 0
             OR EXISTS (SELECT 1 FROM contacts k WHERE k.client_id = c.id AND k.archived_at IS NULL
                         AND position(? in lower(k.name)) > 0))
      ORDER BY lower(c.name), c.id`,
    q, q, q, q, q,
  )
  const statuses = new Map<string, ProjectStatus[]>()
  for (const r of await all<{ client_id: string; status: ProjectStatus }>('SELECT client_id, status FROM projects')) {
    const list = statuses.get(r.client_id) ?? []
    list.push(r.status)
    statuses.set(r.client_id, list)
  }
  const managers = await managersOf(rows.map((r) => ({ id: r.id, owner_id: r.owner_id })))
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    status: clientStatus(statuses.get(r.id) ?? []),
    owner_name: r.owner_name,
    industry: r.industry,
    city: r.city,
    primary_contact: r.primary_contact,
    primary_contact_title: r.primary_contact_title,
    open_enquiries: Number(r.open_enquiries),
    projects: Number(r.projects),
    archived_at: r.archived_at,
    owner_id: r.owner_id,
    manager_id: managers.get(r.id)?.id ?? null,
    manager_name: managers.get(r.id)?.name ?? null,
  }))
}

/** Who looks after each Client, from three queries shared out to all of them (never one per Client). */
async function managersOf(clients: { id: string; owner_id: string | null }[]): Promise<Map<string, { id: string; name: string }>> {
  const out = new Map<string, { id: string; name: string }>()
  if (clients.length === 0) return out
  const ids = clients.map((c) => c.id).join(',')
  const projects = await all<{ client_id: string; code: string; status: ProjectStatus; owner_id: string | null }>(
    "SELECT client_id, code, status, owner_id FROM projects WHERE archived_at IS NULL AND owner_id IS NOT NULL AND client_id = ANY(string_to_array(?, ','))",
    ids,
  )
  const enquiries = await all<{ client_id: string; owner_id: string }>(
    `SELECT client_id, owner_id FROM enquiries
      WHERE archived_at IS NULL AND owner_id IS NOT NULL AND client_id = ANY(string_to_array(?, ','))
      ORDER BY received_on DESC, created_at DESC, id`,
    ids,
  )
  const people = new Map((await all<{ id: string; name: string }>('SELECT id, name FROM users')).map((u) => [u.id, u.name]))
  const projectsOf = new Map<string, typeof projects>()
  for (const p of projects) projectsOf.set(p.client_id, [...(projectsOf.get(p.client_id) ?? []), p])
  const newestEnquiry = new Map<string, string>()
  for (const e of enquiries) if (!newestEnquiry.has(e.client_id)) newestEnquiry.set(e.client_id, e.owner_id)
  const highest = (list: typeof projects) => list.reduce<(typeof projects)[number] | null>((best, p) => (!best || p.code > best.code ? p : best), null)
  for (const c of clients) {
    const mine = projectsOf.get(c.id) ?? []
    const id =
      c.owner_id ??
      highest(mine.filter((p) => p.status === 'active' || p.status === 'paused'))?.owner_id ??
      highest(mine)?.owner_id ??
      newestEnquiry.get(c.id) ??
      null
    const name = id ? people.get(id) : undefined
    if (id && name) out.set(c.id, { id, name })
  }
  return out
}

export type ContactRow = {
  id: string
  client_id: string
  name: string
  title: string | null
  email: string | null
  phone: string | null
  is_primary: number
}

/** The unarchived Contacts of one Client, or of every unarchived Client; primary first, then by name. Empty without
 * `client.view`. */
export async function listContacts(viewer: User, clientId?: string): Promise<ContactRow[]> {
  if (!can(viewer, 'client.view')) return []
  return all<ContactRow>(
    `SELECT k.id, k.client_id, k.name, k.title, k.email, k.phone, k.is_primary
       FROM contacts k JOIN clients c ON c.id = k.client_id
      WHERE k.archived_at IS NULL AND (? <> '' OR c.archived_at IS NULL) AND (? = '' OR k.client_id = ?)
      ORDER BY k.is_primary DESC, lower(k.name), k.id`,
    clientId ?? '', clientId ?? '', clientId ?? '',
  )
}

/** Unarchived notes matching every filter given, in the order the Client page lists them. Empty when no filter is
 * given or without `client.view`. */
export async function listNotes(
  viewer: User,
  filter: { clientId?: string; projectId?: string; enquiryId?: string },
): Promise<(ClientNote & { author_name: string | null })[]> {
  if (!can(viewer, 'client.view')) return []
  if (!filter.clientId && !filter.projectId && !filter.enquiryId) return []
  return all<ClientNote & { author_name: string | null }>(
    `SELECT n.id, n.client_id, n.project_id, n.enquiry_id, n.kind, n.body, n.happened_on, n.author_id, n.created_at,
            n.archived_at, u.name AS author_name
       FROM client_notes n LEFT JOIN users u ON u.id = n.author_id
      WHERE n.archived_at IS NULL AND (? = '' OR n.client_id = ?) AND (? = '' OR n.project_id = ?)
        AND (? = '' OR n.enquiry_id = ?)
      ORDER BY n.happened_on DESC, n.created_at DESC, n.id`,
    filter.clientId ?? '', filter.clientId ?? '', filter.projectId ?? '', filter.projectId ?? '',
    filter.enquiryId ?? '', filter.enquiryId ?? '',
  )
}

export type ClientPage = {
  client: Client & { owner_name: string | null }
  status: ClientStatus
  contacts: Contact[]
  notes: (ClientNote & { author_name: string | null })[]
  projects: { code: string; name: string; status: ProjectStatus }[]
  enquiries: { id: string; title: string; stage: EnquiryStage; received_on: string }[]
}

/** Everything on one Client's page, or null when it is missing or the viewer may not see Clients. */
export async function clientPage(viewer: User, id: string): Promise<ClientPage | null> {
  if (!can(viewer, 'client.view')) return null
  const client = await get<Client & { owner_name: string | null }>(
    `SELECT ${CLIENT_COLUMNS}, u.name AS owner_name FROM clients c LEFT JOIN users u ON u.id = c.owner_id WHERE c.id = ?`,
    id,
  )
  if (!client) return null
  const contacts = await all<Contact>(
    `SELECT id, client_id, name, title, organisation, email, phone, is_primary, note, user_id, created_at, archived_at
       FROM contacts WHERE client_id = ? AND archived_at IS NULL ORDER BY is_primary DESC, lower(name), id`,
    id,
  )
  const notes = await all<ClientNote & { author_name: string | null }>(
    `SELECT n.id, n.client_id, n.project_id, n.enquiry_id, n.kind, n.body, n.happened_on, n.author_id, n.created_at,
            n.archived_at, u.name AS author_name
       FROM client_notes n LEFT JOIN users u ON u.id = n.author_id
      WHERE n.client_id = ? AND n.archived_at IS NULL ORDER BY n.happened_on DESC, n.created_at DESC, n.id`,
    id,
  )
  const projects = await all<{ code: string; name: string; status: ProjectStatus }>(
    'SELECT code, name, status FROM projects WHERE client_id = ? AND archived_at IS NULL ORDER BY code',
    id,
  )
  const enquiries = await all<{ id: string; title: string; stage: EnquiryStage; received_on: string }>(
    'SELECT id, title, stage, received_on FROM enquiries WHERE client_id = ? AND archived_at IS NULL ORDER BY received_on DESC, id',
    id,
  )
  return { client, status: clientStatus(await statusesOf(id)), contacts, notes, projects, enquiries }
}

// --- Validation helpers ----------------------------------------------------------------------------------------

/** Optional text: blank becomes null. */
const text = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .transform((s) => (s === '' ? null : s))
    .nullish()

const NAME = (label: string) =>
  z.string({ error: `${label} is needed.` }).trim().min(1, `${label} is needed.`).max(120, `${label} must be 120 characters or fewer.`)

const DATE = z
  .string({ error: 'Give the date as YYYY-MM-DD.' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Give the date as YYYY-MM-DD.')
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), 'Give the date as YYYY-MM-DD.')

const EMAIL = z
  .string()
  .trim()
  .max(200, 'Email must be 200 characters or fewer.')
  .transform((s) => (s === '' ? null : s))
  .refine((s) => s === null || z.string().email().safeParse(s).success, 'That email address does not look right.')
  .nullish()

function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Check the details and try again.'
}

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })

async function liveNameTaken(name: string, exceptId: string | null): Promise<boolean> {
  const hit = await get(
    'SELECT 1 AS one FROM clients WHERE archived_at IS NULL AND lower(name) = lower(?) AND id <> ?',
    name,
    exceptId ?? '',
  )
  return !!hit
}

/** The person an owner change names: must be an active, signed-in-capable person (not the Client Level). */
async function ownerName(ownerId: string): Promise<string | null> {
  const u = await get<{ name: string }>("SELECT name FROM users WHERE id = ? AND active = 1 AND level <> 'client'", ownerId)
  return u?.name ?? null
}

const DUPLICATE = 'A client with that name already exists.'

/** The work's answer, or the "name taken" refusal when the database's unique index refused a second live Client of
 * that name (two people at the same moment). Caught outside the transaction: inside it, the transaction is over. */
async function nameGuarded<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await work()
  } catch (e) {
    const err = e as { code?: string; constraint_name?: string }
    if (err.code === '23505' && err.constraint_name === 'clients_live_name') return fail(DUPLICATE)
    throw e
  }
}

// --- Clients ---------------------------------------------------------------------------------------------------

const clientFields = {
  legalName: text(200, 'Legal name'),
  website: text(300, 'Website'),
  industry: text(120, 'Industry'),
  city: text(120, 'City'),
  billingAddress: text(500, 'Billing address'),
  gstin: text(30, 'GSTIN'),
  howFound: text(300, 'How found'),
  about: text(5000, 'About'),
  ownerId: z.string().trim().min(1).nullish(),
}

const createSchema = z.object({ name: NAME('A name'), ...clientFields })
export type CreateClientInput = z.input<typeof createSchema>

export async function createClient(actor: User, input: CreateClientInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'client.edit')) return fail(NO)
  const parsed = createSchema.safeParse(input)
  if (!parsed.success) return fail(firstError(parsed.error))
  const v = parsed.data
  const ownerId = v.ownerId ?? null
  if (ownerId && !(await ownerName(ownerId))) return fail(GONE)
  return nameGuarded(() => tx(async () => {
    if (await liveNameTaken(v.name, null)) return fail(DUPLICATE)
    const id = newId()
    await run(
      `INSERT INTO clients (id, name, legal_name, website, industry, city, billing_address, gstin, how_found, about,
                            owner_id, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, v.name, v.legalName ?? null, v.website ?? null, v.industry ?? null, v.city ?? null, v.billingAddress ?? null,
      v.gstin ?? null, v.howFound ?? null, v.about ?? null, ownerId, actor.id, now(),
    )
    await record(actor, { kind: 'other', what: 'Added a client', detail: v.name, subject: { type: 'client', id }, clientId: id })
    return { ok: true as const, data: { id } }
  }))
}

const updateSchema = z.object({ name: NAME('A name').optional(), ...clientFields })
export type UpdateClientInput = z.input<typeof updateSchema>

const CLIENT_COLUMN_OF: Record<string, string> = {
  name: 'name', legalName: 'legal_name', website: 'website', industry: 'industry', city: 'city',
  billingAddress: 'billing_address', gstin: 'gstin', howFound: 'how_found', about: 'about', ownerId: 'owner_id',
}

/** Changes only the fields given. An owner change is recorded as an assignment. */
export async function updateClient(actor: User, id: string, patch: UpdateClientInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'client.edit')) return fail(NO)
  if (typeof id !== 'string') return fail(GONE)
  const parsed = updateSchema.safeParse(patch)
  if (!parsed.success) return fail(firstError(parsed.error))
  const v = parsed.data as Record<string, string | null | undefined>
  return nameGuarded(() => tx(async () => {
    const current = await get<{ name: string; owner_id: string | null; archived_at: string | null }>(
      'SELECT name, owner_id, archived_at FROM clients WHERE id = ?',
      id,
    )
    if (!current) return fail(GONE)
    const sets: string[] = []
    const params: (string | null)[] = []
    for (const key of Object.keys(CLIENT_COLUMN_OF)) {
      if (!(key in patch) || v[key] === undefined) continue
      sets.push(`${CLIENT_COLUMN_OF[key]} = ?`)
      params.push(v[key] ?? null)
    }
    if (sets.length === 0) return { ok: true as const, data: { id } }
    if (v.name != null && !current.archived_at && (await liveNameTaken(v.name, id))) return fail(DUPLICATE)
    let ownerChange: { from: string | null; to: string | null } | null = null
    if ('ownerId' in patch && (v.ownerId ?? null) !== current.owner_id) {
      const to = v.ownerId ? await ownerName(v.ownerId) : null
      if (v.ownerId && !to) return fail(GONE)
      const from = current.owner_id ? ((await get<{ name: string }>('SELECT name FROM users WHERE id = ?', current.owner_id))?.name ?? null) : null
      ownerChange = { from, to }
    }
    await run(`UPDATE clients SET ${sets.join(', ')} WHERE id = ?`, ...params, id)
    await audit(actor, 'Edited a client', v.name ?? current.name)
    if (ownerChange) {
      await record(actor, {
        kind: 'assignment', what: 'Changed the owner of a client', subject: { type: 'client', id },
        from: ownerChange.from, to: ownerChange.to, detail: v.name ?? current.name, clientId: id,
      })
    }
    return { ok: true as const, data: { id } }
  }))
}

/** Archives a Client. Refused while an unarchived Project of theirs is Active or Paused. */
export async function archiveClient(actor: User, id: string): Promise<Result<{ id: string }>> {
  if (!can(actor, 'client.edit')) return fail(NO)
  if (typeof id !== 'string') return fail(GONE)
  return tx(async () => {
    const c = await get<{ name: string; archived_at: string | null }>('SELECT name, archived_at FROM clients WHERE id = ?', id)
    if (!c) return fail(GONE)
    if (c.archived_at) return { ok: true as const, data: { id } }
    const running = await get(
      "SELECT 1 AS one FROM projects WHERE client_id = ? AND archived_at IS NULL AND status IN ('active', 'paused')",
      id,
    )
    if (running) return fail('Finish or cancel its projects first.')
    await run('UPDATE clients SET archived_at = ? WHERE id = ?', now(), id)
    await audit(actor, 'Archived a client', c.name)
    return { ok: true as const, data: { id } }
  })
}

export async function restoreClient(actor: User, id: string): Promise<Result<{ id: string }>> {
  if (!can(actor, 'client.edit')) return fail(NO)
  if (typeof id !== 'string') return fail(GONE)
  return nameGuarded(() => tx(async () => {
    const c = await get<{ name: string; archived_at: string | null }>('SELECT name, archived_at FROM clients WHERE id = ?', id)
    if (!c) return fail(GONE)
    if (!c.archived_at) return { ok: true as const, data: { id } }
    if (await liveNameTaken(c.name, id)) return fail(DUPLICATE)
    await run('UPDATE clients SET archived_at = NULL WHERE id = ?', id)
    await audit(actor, 'Restored a client', c.name)
    return { ok: true as const, data: { id } }
  }))
}

// --- Contacts --------------------------------------------------------------------------------------------------

const contactFields = {
  title: text(120, 'Title'),
  organisation: text(160, 'Organisation'),
  email: EMAIL,
  phone: text(40, 'Phone'),
  isPrimary: z.boolean().nullish(),
  note: text(2000, 'Note'),
}
const addContactSchema = z.object({ name: NAME('A name'), ...contactFields })
const updateContactSchema = z.object({ name: NAME('A name').optional(), ...contactFields })
export type AddContactInput = z.input<typeof addContactSchema>
export type UpdateContactInput = z.input<typeof updateContactSchema>

export async function addContact(actor: User, clientId: string, input: AddContactInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'client.edit')) return fail(NO)
  if (typeof clientId !== 'string') return fail(GONE)
  const parsed = addContactSchema.safeParse(input)
  if (!parsed.success) return fail(firstError(parsed.error))
  const v = parsed.data
  return tx(async () => {
    const client = await get<{ name: string }>('SELECT name FROM clients WHERE id = ?', clientId)
    if (!client) return fail(GONE)
    const id = newId()
    if (v.isPrimary) await run('UPDATE contacts SET is_primary = 0 WHERE client_id = ?', clientId)
    await run(
      `INSERT INTO contacts (id, client_id, name, title, organisation, email, phone, is_primary, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, clientId, v.name, v.title ?? null, v.organisation ?? null, v.email ?? null, v.phone ?? null,
      v.isPrimary ? 1 : 0, v.note ?? null, now(),
    )
    await audit(actor, 'Added a contact', `${v.name}, ${client.name}`)
    return { ok: true as const, data: { id } }
  })
}

const CONTACT_COLUMN_OF: Record<string, string> = {
  name: 'name', title: 'title', organisation: 'organisation', email: 'email', phone: 'phone', note: 'note',
}

export async function updateContact(actor: User, contactId: string, patch: UpdateContactInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'client.edit')) return fail(NO)
  if (typeof contactId !== 'string') return fail(GONE)
  const parsed = updateContactSchema.safeParse(patch)
  if (!parsed.success) return fail(firstError(parsed.error))
  const v = parsed.data as Record<string, string | boolean | null | undefined>
  return tx(async () => {
    const c = await get<{ client_id: string; name: string }>('SELECT client_id, name FROM contacts WHERE id = ?', contactId)
    if (!c) return fail(GONE)
    const sets: string[] = []
    const params: (string | number | null)[] = []
    for (const key of Object.keys(CONTACT_COLUMN_OF)) {
      if (!(key in patch) || v[key] === undefined) continue
      sets.push(`${CONTACT_COLUMN_OF[key]} = ?`)
      params.push((v[key] as string | null) ?? null)
    }
    if ('isPrimary' in patch && v.isPrimary != null) {
      if (v.isPrimary) await run('UPDATE contacts SET is_primary = 0 WHERE client_id = ?', c.client_id)
      sets.push('is_primary = ?')
      params.push(v.isPrimary ? 1 : 0)
    }
    if (sets.length === 0) return { ok: true as const, data: { id: contactId } }
    await run(`UPDATE contacts SET ${sets.join(', ')} WHERE id = ?`, ...params, contactId)
    await audit(actor, 'Edited a contact', (v.name as string | undefined) ?? c.name)
    return { ok: true as const, data: { id: contactId } }
  })
}

/** Archives a Contact (and takes the primary flag off it). */
export async function archiveContact(actor: User, contactId: string): Promise<Result<{ id: string }>> {
  if (!can(actor, 'client.edit')) return fail(NO)
  if (typeof contactId !== 'string') return fail(GONE)
  return tx(async () => {
    const c = await get<{ name: string; archived_at: string | null }>('SELECT name, archived_at FROM contacts WHERE id = ?', contactId)
    if (!c) return fail(GONE)
    if (c.archived_at) return { ok: true as const, data: { id: contactId } }
    await run('UPDATE contacts SET archived_at = ?, is_primary = 0 WHERE id = ?', now(), contactId)
    await audit(actor, 'Archived a contact', c.name)
    return { ok: true as const, data: { id: contactId } }
  })
}

// --- Notes -----------------------------------------------------------------------------------------------------

const noteSchema = z.object({
  kind: z.enum(NOTE_KINDS, { error: 'Choose what kind of note it is.' }),
  body: z.string({ error: 'Write the note.' }).trim().min(1, 'Write the note.').max(5000, 'A note must be 5000 characters or fewer.'),
  happenedOn: DATE,
  projectId: z.string().trim().min(1).nullish(),
  enquiryId: z.string().trim().min(1).nullish(),
})
export type AddNoteInput = { kind: NoteKind; body: string; happenedOn: string; projectId?: string | null; enquiryId?: string | null }

export async function addNote(actor: User, clientId: string, input: AddNoteInput): Promise<Result<{ id: string }>> {
  if (!can(actor, 'client.edit')) return fail(NO)
  if (typeof clientId !== 'string') return fail(GONE)
  const parsed = noteSchema.safeParse(input)
  if (!parsed.success) return fail(firstError(parsed.error))
  const v = parsed.data
  return tx(async () => {
    const client = await get<{ name: string }>('SELECT name FROM clients WHERE id = ?', clientId)
    if (!client) return fail(GONE)
    if (v.projectId && !(await get('SELECT 1 AS one FROM projects WHERE id = ? AND client_id = ?', v.projectId, clientId))) return fail(GONE)
    if (v.enquiryId && !(await get('SELECT 1 AS one FROM enquiries WHERE id = ? AND client_id = ?', v.enquiryId, clientId))) return fail(GONE)
    const id = newId()
    await run(
      `INSERT INTO client_notes (id, client_id, project_id, enquiry_id, kind, body, happened_on, author_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, clientId, v.projectId ?? null, v.enquiryId ?? null, v.kind, v.body, v.happenedOn, actor.id, now(),
    )
    await audit(actor, 'Added a note', client.name)
    return { ok: true as const, data: { id } }
  })
}

/** Archives a note: its author or an Admin. */
export async function archiveNote(actor: User, noteId: string): Promise<Result<{ id: string }>> {
  if (!can(actor, 'client.edit')) return fail(NO)
  if (typeof noteId !== 'string') return fail(GONE)
  return tx(async () => {
    const n = await get<{ author_id: string; client_id: string; archived_at: string | null }>(
      'SELECT author_id, client_id, archived_at FROM client_notes WHERE id = ?',
      noteId,
    )
    if (!n) return fail(GONE)
    if (n.author_id !== actor.id && actor.level !== 'admin') return fail(NO)
    if (n.archived_at) return { ok: true as const, data: { id: noteId } }
    await run('UPDATE client_notes SET archived_at = ? WHERE id = ?', now(), noteId)
    await audit(actor, 'Archived a note')
    return { ok: true as const, data: { id: noteId } }
  })
}
