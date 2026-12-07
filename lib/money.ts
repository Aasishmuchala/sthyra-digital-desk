// The money figures: an Enquiry's Expected value and a Project's Agreed value, each with its "a month" marker.
// This is the ONLY file that names the money columns (tests/unit/fences.test.ts fails if another does), so a page
// that never calls in here cannot show money by accident. Every read answers nothing to someone without money.view.
//   const values = await agreedValues(viewer, projects.map((p) => p.id))   an empty Map for a Member
//   await setAgreedValue(actor, projectId, 5_000_000)                       Result; records the change (kind 'value')
// Sums are kept as two numbers, one-time and a month, and are never added together (decision 27).
import { z } from 'zod'
import { all, get, run, tx } from './db'
import { can } from './access'
import { record } from './audit'
import type { Result, User } from './types'

export type Value = { amount: number | null; monthly: boolean }
export type Sums = { oneTime: number; monthly: number }

const NOT_ALLOWED = 'You cannot do that.'
const NOT_FOUND = 'That was not found.'
const BAD_AMOUNT = 'Write the amount in whole rupees.'

const Amount = z.number().int().min(0).max(1_000_000_000_000).nullable()

/** The value as the audit log keeps it: "4750000", "120000 a month", or null for no value. */
const asText = (v: Value): string | null => (v.amount === null ? null : `${v.amount}${v.monthly ? ' a month' : ''}`)

type Row = { id: string; amount: number | null; monthly: number }
const toValue = (r: { amount: number | null; monthly: number }): Value => ({ amount: r.amount ?? null, monthly: r.monthly === 1 })
const toMap = (rows: Row[]) => new Map(rows.map((r) => [r.id, toValue(r)]))

/** May this person see money at all? */
export function canSeeMoney(viewer: User | null | undefined): boolean {
  return can(viewer, 'money.view')
}

/** Each Enquiry's Expected value, by id. Empty when `viewer` may not see money. */
export async function expectedValues(viewer: User, enquiryIds: string[]): Promise<Map<string, Value>> {
  if (!canSeeMoney(viewer) || enquiryIds.length === 0) return new Map()
  const rows = await all<Row>(
    `SELECT id, expected_value AS amount, expected_monthly AS monthly FROM enquiries WHERE id = ANY(string_to_array(?, ','))`,
    enquiryIds.join(','),
  )
  return toMap(rows)
}

/** Each Project's Agreed value, by id. Empty when `viewer` may not see money. */
export async function agreedValues(viewer: User, projectIds: string[]): Promise<Map<string, Value>> {
  if (!canSeeMoney(viewer) || projectIds.length === 0) return new Map()
  const rows = await all<Row>(
    `SELECT id, agreed_value AS amount, agreed_monthly AS monthly FROM projects WHERE id = ANY(string_to_array(?, ','))`,
    projectIds.join(','),
  )
  return toMap(rows)
}

/** Sets an Enquiry's Expected value (null clears it). `monthly` left out keeps the marker it had. */
export async function setExpectedValue(actor: User, enquiryId: string, amount: number | null, monthly?: boolean): Promise<Result> {
  if (!can(actor, 'money.edit')) return { ok: false, error: NOT_ALLOWED }
  if (!Amount.safeParse(amount).success) return { ok: false, error: BAD_AMOUNT }
  const change = await tx(async () => {
    const was = await get<{ amount: number | null; monthly: number; client_id: string }>(
      'SELECT expected_value AS amount, expected_monthly AS monthly, client_id FROM enquiries WHERE id = ? FOR UPDATE',
      enquiryId,
    )
    if (!was) return null
    const next: Value = { amount, monthly: monthly ?? was.monthly === 1 }
    await run('UPDATE enquiries SET expected_value = ?, expected_monthly = ? WHERE id = ?', next.amount, next.monthly ? 1 : 0, enquiryId)
    return { from: asText(toValue(was)), to: asText(next), clientId: was.client_id }
  })
  if (!change) return { ok: false, error: NOT_FOUND }
  await record(actor, {
    kind: 'value',
    what: 'Changed the Expected value',
    subject: { type: 'enquiry', id: enquiryId },
    from: change.from,
    to: change.to,
    clientId: change.clientId,
  })
  return { ok: true, data: null }
}

/** Sets a Project's Agreed value (null clears it). `monthly` left out keeps the marker it had. */
export async function setAgreedValue(actor: User, projectId: string, amount: number | null, monthly?: boolean): Promise<Result> {
  if (!can(actor, 'money.edit')) return { ok: false, error: NOT_ALLOWED }
  if (!Amount.safeParse(amount).success) return { ok: false, error: BAD_AMOUNT }
  const change = await tx(async () => {
    const was = await get<{ amount: number | null; monthly: number; client_id: string }>(
      'SELECT agreed_value AS amount, agreed_monthly AS monthly, client_id FROM projects WHERE id = ? FOR UPDATE',
      projectId,
    )
    if (!was) return null
    const next: Value = { amount, monthly: monthly ?? was.monthly === 1 }
    await run('UPDATE projects SET agreed_value = ?, agreed_monthly = ? WHERE id = ?', next.amount, next.monthly ? 1 : 0, projectId)
    return { from: asText(toValue(was)), to: asText(next), clientId: was.client_id }
  })
  if (!change) return { ok: false, error: NOT_FOUND }
  await record(actor, {
    kind: 'value',
    what: 'Changed the Agreed value',
    subject: { type: 'project', id: projectId },
    from: change.from,
    to: change.to,
    projectId,
    clientId: change.clientId,
  })
  return { ok: true, data: null }
}

/**
 * The Won step: gives the new Project its Agreed value. Call it inside the caller's tx(). The value is `amount` when
 * given, else the Enquiry's Expected value; the marker is `monthly` when given, else the Enquiry's.
 */
export async function carryValue(
  actor: User,
  enquiryId: string,
  projectId: string,
  amount?: number | null,
  monthly?: boolean,
): Promise<Result<Value>> {
  if (!can(actor, 'money.edit')) return { ok: false, error: NOT_ALLOWED }
  if (amount !== undefined && !Amount.safeParse(amount).success) return { ok: false, error: BAD_AMOUNT }
  const enquiry = await get<{ amount: number | null; monthly: number; client_id: string }>(
    'SELECT expected_value AS amount, expected_monthly AS monthly, client_id FROM enquiries WHERE id = ?',
    enquiryId,
  )
  if (!enquiry) return { ok: false, error: NOT_FOUND }
  const value: Value = { amount: amount === undefined ? (enquiry.amount ?? null) : amount, monthly: monthly ?? enquiry.monthly === 1 }
  const { changes } = await run('UPDATE projects SET agreed_value = ?, agreed_monthly = ? WHERE id = ?', value.amount, value.monthly ? 1 : 0, projectId)
  if (changes === 0) return { ok: false, error: NOT_FOUND }
  await record(actor, {
    kind: 'value',
    what: 'Set the Agreed value',
    subject: { type: 'project', id: projectId },
    from: null,
    to: asText(value),
    projectId,
    clientId: enquiry.client_id,
  })
  return { ok: true, data: value }
}

const zero = (): Sums => ({ oneTime: 0, monthly: 0 })

/**
 * Per Client: the Agreed value of its unarchived Active or Paused Projects, and the Expected value of its unarchived
 * open Enquiries (New, Discovery, Proposal sent). Empty when `viewer` may not see money.
 */
export async function clientTotals(viewer: User, clientIds: string[]): Promise<Map<string, { agreed: Sums; openExpected: Sums }>> {
  const out = new Map<string, { agreed: Sums; openExpected: Sums }>()
  if (!canSeeMoney(viewer) || clientIds.length === 0) return out
  for (const id of clientIds) out.set(id, { agreed: zero(), openExpected: zero() })
  const ids = clientIds.join(',')
  const agreed = await all<{ client_id: string; monthly: number; total: number }>(
    `SELECT client_id, agreed_monthly AS monthly, coalesce(sum(agreed_value), 0) AS total FROM projects
      WHERE client_id = ANY(string_to_array(?, ',')) AND archived_at IS NULL AND status IN ('active', 'paused')
      GROUP BY client_id, agreed_monthly`,
    ids,
  )
  const expected = await all<{ client_id: string; monthly: number; total: number }>(
    `SELECT client_id, expected_monthly AS monthly, coalesce(sum(expected_value), 0) AS total FROM enquiries
      WHERE client_id = ANY(string_to_array(?, ',')) AND archived_at IS NULL AND stage IN ('new', 'discovery', 'proposal_sent')
      GROUP BY client_id, expected_monthly`,
    ids,
  )
  for (const r of agreed) {
    const t = out.get(r.client_id)
    if (t) t.agreed[r.monthly === 1 ? 'monthly' : 'oneTime'] += r.total
  }
  for (const r of expected) {
    const t = out.get(r.client_id)
    if (t) t.openExpected[r.monthly === 1 ? 'monthly' : 'oneTime'] += r.total
  }
  return out
}

/** The company's pipeline: the Expected value of every unarchived Enquiry at New, Discovery or Proposal sent. Admin
 * only (a company-wide figure); null for everyone else. */
export async function pipelineTotals(viewer: User): Promise<Sums | null> {
  if (!can(viewer, 'figures.company')) return null
  const rows = await all<{ monthly: number; total: number }>(
    `SELECT expected_monthly AS monthly, coalesce(sum(expected_value), 0) AS total FROM enquiries
      WHERE archived_at IS NULL AND stage IN ('new', 'discovery', 'proposal_sent')
      GROUP BY expected_monthly`,
  )
  const sums = zero()
  for (const r of rows) sums[r.monthly === 1 ? 'monthly' : 'oneTime'] += r.total
  return sums
}
