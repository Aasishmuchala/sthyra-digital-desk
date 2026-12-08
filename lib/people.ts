// People: who has a login, their Level, Departments and profile. Operations, not reads (lib/team.ts reads).
// Moved from the sister app's Settings actions with the same rules and messages; only the Levels (admin, manager,
// member), the Departments and the invitation steps are new.
//   const r = await addPerson(admin, { name, email, job, level: 'member', departments: ['creative'] })
import { z } from 'zod'
import { endSessionsOf, hashPassword } from '@/lib/auth'
import { all, get, run, tx, newId, now } from '@/lib/db'
import { audit } from '@/lib/audit'
import { can } from '@/lib/access'
import { generatePassword } from '@/lib/password'
import { createInvite } from '@/lib/notify'
import { loginCreated } from '@/lib/notify/events'
import { DEPARTMENTS, DEPARTMENTS_LABEL, LEVELS_LABEL, type Department, type Level } from '@/lib/domain'
import { DEFAULT_THEME, getSetting, isTheme } from '@/lib/themes'
import type { Result, User } from '@/lib/types'

const NO: Result<never> = { ok: false, error: 'You cannot do that.' }
const NOT_FOUND: Result<never> = { ok: false, error: 'That person was not found.' }
const LAST_ADMIN = 'There must always be one active Admin.'
/** The Levels a person can be given here. The Client Level has no sign-in in Phase 1. */
const LEVELS_OFFERED = ['admin', 'manager', 'member'] as const
// Nobody is given a password: a login starts with one nobody knows, and the person chooses their own through
// a one-time link (emailed, and shown once on the page in case email is not set up).
const unusable = () => hashPassword(generatePassword() + generatePassword())

type Row = { id: string; name: string; level: Level; active: number; last_sign_in_at: string | null }
const activeAdmins = async () => (await get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE level = 'admin' AND active = 1"))?.n ?? 0
/** Inside tx(): locks the active Admins' rows (in one order, so two callers never wait on each other), so two Admins
 * acting at the same moment take turns, and the second counts what the first left. */
const lockAdmins = () => all("SELECT id FROM users WHERE level = 'admin' AND active = 1 ORDER BY id FOR UPDATE")
const staffRow = (id: string) =>
  get<Row>("SELECT id, name, level, active, last_sign_in_at FROM users WHERE id = ? AND level != 'client'", String(id))

/** The first message of a failed zod parse, in the plain sentences below. */
const first = (e: z.ZodError) => e.issues[0]?.message ?? 'Check the details and try again.'
/** A tampered call to a server action may send anything where the details belong: only a plain object is read. */
const isInput = (v: unknown): boolean => typeof v === 'object' && v !== null && !Array.isArray(v)
const BAD_INPUT: Result<never> = { ok: false, error: 'Check the details and try again.' }

const nameField = z.string({ error: 'Give the person a name (up to 80 characters).' }).trim().min(1, 'Give the person a name (up to 80 characters).').max(80, 'Give the person a name (up to 80 characters).')
const jobField = z.string().trim().max(80, 'Keep the work line under 80 characters.')
const phoneField = z.string().trim().max(40, 'Keep the phone number under 40 characters.')
const departmentsField = z.array(z.enum(DEPARTMENTS, { error: 'Choose a Department from the list.' }), { error: 'Choose a Department from the list.' })
const unique = (d: Department[]): Department[] => DEPARTMENTS.filter((x) => d.includes(x))

const addSchema = z.object({
  name: nameField,
  email: z.string({ error: 'That email does not look right.' }).trim().toLowerCase().max(120, 'That email does not look right.').regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'That email does not look right.'),
  job: jobField.default(''),
  phone: phoneField.default(''),
  level: z.enum(LEVELS_OFFERED, { error: 'Choose a Level.' }),
  departments: departmentsField,
})

export async function addPerson(
  actor: User,
  input: { name: string; email: string; job?: string; phone?: string; level: string; departments: Department[] },
): Promise<Result<{ link: string }>> {
  if (!can(actor, 'settings.people')) return NO
  if (!isInput(input)) return BAD_INPUT
  const p = addSchema.safeParse({ ...input, job: input.job ?? '', phone: input.phone ?? '' })
  if (!p.success) return { ok: false, error: first(p.error) }
  const v = p.data
  if (await get('SELECT 1 FROM users WHERE email = ?', v.email)) return { ok: false, error: 'That email is already in use.' }
  const id = newId()
  const departments = unique(v.departments)
  // A new person starts with the design the studio has chosen, as Settings says; they can pick their own afterwards.
  const studio = await getSetting('studio_theme', DEFAULT_THEME)
  const theme = isTheme(studio) ? studio : DEFAULT_THEME
  const link = await tx(async () => {
    await run(
      'INSERT INTO users (id, email, name, level, job, phone, password_hash, theme, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
      id, v.email, v.name, v.level, v.job || null, v.phone || null, unusable(), theme, now(),
    )
    for (const d of departments) await run('INSERT INTO user_departments (user_id, department) VALUES (?, ?)', id, d)
    return createInvite(id)
  })
  await loginCreated(id, link)
  await audit(actor, 'Added a person', `${v.name} (${v.email}), ${LEVELS_LABEL[v.level]}`)
  return { ok: true, data: { link } }
}

export async function changeLevel(actor: User, userId: string, level: string): Promise<Result> {
  if (!can(actor, 'settings.people')) return NO
  const asked = z.enum(LEVELS_OFFERED).safeParse(level)
  if (!asked.success) return { ok: false, error: 'Choose a Level.' }
  const row = await staffRow(userId)
  if (!row) return NOT_FOUND
  if (row.level === asked.data) return { ok: true, data: null }
  if (row.level === 'admin' && row.id === actor.id) return { ok: false, error: 'You cannot demote yourself.' }
  // The count and the write in one transaction, after the lock: read the person again there.
  let from = row.level
  const refused = await tx(async (): Promise<Result | null> => {
    await lockAdmins()
    const fresh = await staffRow(userId)
    if (!fresh) return NOT_FOUND
    if (fresh.level === asked.data) return { ok: true, data: null }
    if (fresh.level === 'admin' && fresh.active && (await activeAdmins()) <= 1) return { ok: false, error: LAST_ADMIN }
    from = fresh.level
    await run('UPDATE users SET level = ? WHERE id = ?', asked.data, fresh.id)
    await endSessionsOf(fresh.id)
    return null
  })
  if (refused) return refused
  await audit(actor, 'Changed a Level', `${row.name}: ${LEVELS_LABEL[from]} to ${LEVELS_LABEL[asked.data]}`)
  return { ok: true, data: null }
}

export async function setAccess(actor: User, userId: string, on: boolean): Promise<Result> {
  if (!can(actor, 'settings.people')) return NO
  const row = await staffRow(userId)
  if (!row) return NOT_FOUND
  if (!on && row.id === actor.id) return { ok: false, error: 'You cannot switch yourself off.' }
  // The count and the write in one transaction, after the lock: read the person again there.
  const refused = await tx(async (): Promise<Result | null> => {
    await lockAdmins()
    const fresh = await staffRow(userId)
    if (!fresh) return NOT_FOUND
    if (!on && fresh.level === 'admin' && fresh.active && (await activeAdmins()) <= 1) return { ok: false, error: LAST_ADMIN }
    await run('UPDATE users SET active = ? WHERE id = ?', on ? 1 : 0, fresh.id)
    if (!on) await endSessionsOf(fresh.id)
    return null
  })
  if (refused) return refused
  await audit(actor, on ? 'Switched access on' : 'Switched access off', row.name)
  return { ok: true, data: null }
}

/** "Send a new set-password link": their old password stops working, their sessions end, and a fresh link is made and emailed. */
export async function resetPassword(actor: User, userId: string): Promise<Result<{ link: string }>> {
  if (!can(actor, 'settings.people')) return NO
  const row = await staffRow(userId)
  if (!row) return NOT_FOUND
  if (!row.active) return { ok: false, error: 'Switch their access on first.' }
  const link = await tx(async () => {
    await run('UPDATE users SET password_hash = ?, must_change = 0 WHERE id = ?', unusable(), row.id)
    await endSessionsOf(row.id)
    return createInvite(row.id)
  })
  await loginCreated(row.id, link)
  await audit(actor, 'Sent a new set-password link', row.name)
  return { ok: true, data: { link } }
}

/** Replaces a person's Departments. A label only: it grants no access. */
export async function setDepartments(actor: User, userId: string, departments: Department[]): Promise<Result> {
  if (!can(actor, 'settings.people')) return NO
  const p = departmentsField.safeParse(departments)
  if (!p.success) return { ok: false, error: first(p.error) }
  const row = await staffRow(userId)
  if (!row) return NOT_FOUND
  const next = unique(p.data)
  await tx(async () => {
    await run('DELETE FROM user_departments WHERE user_id = ?', row.id)
    for (const d of next) await run('INSERT INTO user_departments (user_id, department) VALUES (?, ?)', row.id, d)
  })
  await audit(actor, 'Changed Departments', `${row.name}: ${next.map((d) => DEPARTMENTS_LABEL[d]).join(', ') || 'none'}`)
  return { ok: true, data: null }
}

/** A fresh invitation link, emailed again, for a person who has never signed in. */
export async function resendInvite(actor: User, userId: string): Promise<Result<{ link: string }>> {
  if (!can(actor, 'settings.people')) return NO
  const row = await staffRow(userId)
  if (!row) return NOT_FOUND
  if (row.last_sign_in_at) return { ok: false, error: 'That person has already signed in.' }
  if (!row.active) return { ok: false, error: 'Switch their access on first.' }
  const link = await createInvite(row.id)
  await loginCreated(row.id, link)
  await audit(actor, 'Sent the invitation again', row.name)
  return { ok: true, data: { link } }
}

/** Uses up the links of a person who has never signed in and switches their access off. Nothing is deleted. */
export async function cancelInvite(actor: User, userId: string): Promise<Result> {
  if (!can(actor, 'settings.people')) return NO
  const row = await staffRow(userId)
  if (!row) return NOT_FOUND
  if (row.last_sign_in_at) return { ok: false, error: 'That person has already signed in.' }
  if (row.id === actor.id) return { ok: false, error: 'You cannot switch yourself off.' }
  if (row.level === 'admin' && row.active && (await activeAdmins()) <= 1) return { ok: false, error: LAST_ADMIN }
  await tx(async () => {
    await run('UPDATE reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', now(), row.id)
    await run('UPDATE users SET active = 0 WHERE id = ?', row.id)
    await endSessionsOf(row.id)
  })
  await audit(actor, 'Cancelled an invitation', row.name)
  return { ok: true, data: null }
}

const profileSchema = z.object({ name: nameField, job: jobField, phone: phoneField })

/** An Admin may change anyone's profile; everyone may change their own. */
export async function updateProfile(actor: User, userId: string, input: { name: string; job: string; phone: string }): Promise<Result> {
  const own = actor.id === userId && actor.active === 1
  if (!own && !can(actor, 'settings.people')) return NO
  if (!isInput(input)) return BAD_INPUT
  const p = profileSchema.safeParse({ name: input.name, job: input.job ?? '', phone: input.phone ?? '' })
  if (!p.success) return { ok: false, error: first(p.error) }
  const row = await staffRow(userId)
  if (!row) return NOT_FOUND
  await run('UPDATE users SET name = ?, job = ?, phone = ? WHERE id = ?', p.data.name, p.data.job || null, p.data.phone || null, row.id)
  await audit(actor, 'Changed a profile', p.data.name)
  return { ok: true, data: null }
}

/** Switches the actor's own morning email of due and overdue tasks. */
export async function setDigest(actor: User, on: boolean): Promise<Result> {
  if (actor.active !== 1) return NO
  await run('UPDATE users SET digest = ? WHERE id = ?', on ? 1 : 0, actor.id)
  await audit(actor, on ? 'Switched the morning email on' : 'Switched the morning email off')
  return { ok: true, data: null }
}
