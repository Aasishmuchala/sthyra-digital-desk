// Sign-in, sessions and the signed-in person. Passwords are scrypt hashes; the cookie holds a random
// token and the database holds only its sha256, so a copy of the database cannot be used to sign in.
import { cookies, headers } from 'next/headers'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { get, run, now } from './db'
import { audit } from './audit'
import { checkPassword } from './password'
import { allow } from './security/limit'
import { senderAddress } from './security/sender'
import type { Result, User } from './types'

// Settings from the environment, read here only (each time, so a test can set them).
//   NODE_ENV=production        the cookie is sent over https only, under the __Host- prefix
//   DESK_INSECURE_COOKIES=1    turn that off, for `next start` on http://localhost (ignored on Vercel)
//   DESK_SECURE_COOKIES=1      turn it on outside production
const secure = () =>
  process.env.DESK_SECURE_COOKIES === '1' ||
  (process.env.NODE_ENV === 'production' && (process.env.DESK_INSECURE_COOKIES !== '1' || !!process.env.VERCEL))
const cookieName = () => (secure() ? '__Host-ddesk_session' : 'ddesk_session')
const DAY_MS = 86_400_000
const LIFE_MS = 14 * DAY_MS // a session lasts at most this long
const IDLE_MS = 3 * DAY_MS // and is dropped after this long without use
const SEEN_EVERY_MS = 60 * 60_000 // last_seen_at is written at most this often

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  return `s1$${salt.toString('hex')}$${scryptSync(password, salt, 32).toString('hex')}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [tag, saltHex, keyHex] = stored.split('$')
  if (tag !== 's1' || !saltHex || !keyHex) return false
  const want = Buffer.from(keyHex, 'hex')
  const got = scryptSync(password, Buffer.from(saltHex, 'hex'), want.length)
  return got.length === want.length && timingSafeEqual(got, want)
}

const sha = (token: string) => createHash('sha256').update(token).digest('hex')
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

// A few wrong tries are fine; a stream of them is not. Counted per email AND per sender, and only failures
// count, so one person hammering an address cannot lock its owner out from elsewhere. Kept in the database
// (keyed by a hash, so no addresses are stored) so it survives restarts and holds across server processes.
// The 10th failure inside 10 minutes locks that pair for the next 10 minutes; a success clears it.
const WINDOW_MS = 10 * 60_000
const MAX_FAILS = 10
async function locked(key: string): Promise<boolean> {
  await run('DELETE FROM sign_in_tries WHERE since <= ?', ago(WINDOW_MS))
  const t = await get<{ n: number }>('SELECT n FROM sign_in_tries WHERE key = ?', key)
  return !!t && t.n >= MAX_FAILS
}
async function failed(key: string): Promise<void> {
  // One statement, so two processes counting at once cannot lose a failure. In the UPDATE, `n` and `since`
  // are the old values: inside the window the count goes up, and the failure that reaches the limit restarts
  // the clock so the lock lasts a full window; outside it the count starts again.
  const t = now()
  const cut = ago(WINDOW_MS)
  await run(
    `INSERT INTO sign_in_tries (key, n, since) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       n = CASE WHEN sign_in_tries.since > ? THEN sign_in_tries.n + 1 ELSE 1 END,
       since = CASE WHEN sign_in_tries.since > ? AND sign_in_tries.n + 1 < ? THEN sign_in_tries.since ELSE ? END`,
    key, t, cut, cut, MAX_FAILS, t,
  )
}

/** How many times `key` was counted by allow() in the last `windowSeconds`, without counting this look. */
async function failuresOf(key: string, windowSeconds: number): Promise<number> {
  return (await get<{ n: number }>('SELECT count(*) AS n FROM limit_hits WHERE key = ? AND at > ?', key, Date.now() - windowSeconds * 1000))?.n ?? 0
}

// Read as everywhere else: the last x-forwarded-for entry, the one our own proxy added (lib/security/sender.ts).
async function sender(): Promise<string> {
  const head = await headers()
  return senderAddress(head.get('x-forwarded-for'), head.get('x-real-ip'), 'local')
}

/** Starts a session for this person: a new random token in the cookie, its hash in the database. */
async function startSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url')
  const t = now()
  const expires = new Date(Date.now() + LIFE_MS)
  await run(
    'INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)',
    sha(token), userId, t, expires.toISOString(), t,
  )
  const jar = await cookies()
  jar.set(cookieName(), token, { httpOnly: true, sameSite: 'lax', secure: secure(), path: '/', expires })
}

/**
 * Checks an email and password and starts a session.
 * Admins, managers and members may sign in; a client may not (there is no client door yet).
 * Every failure gets the same answer.
 */
export async function signIn(email: string, password: string): Promise<User | null> {
  const mail = email.trim().toLowerCase()
  if (!mail || !password || mail.length > 320 || password.length > 200) return null
  const from = sha(await sender())
  // Floods are refused before any hashing, with the same answer: at most 30 FAILURES per sender, and 20 failures
  // per address from all senders together, in 10 minutes. Successful sign-ins never count, so a whole office
  // behind one address (or a test run) is not locked out by signing in normally.
  const bySender = `sign-in-fail-from:${from}`
  if ((await failuresOf(bySender, 600)) >= 30) return null
  const byEmail = `sign-in-fail:${sha(mail)}`
  if ((await failuresOf(byEmail, 600)) >= 20) return null
  const tries = sha(`${mail}|${await sender()}`)
  if (await locked(tries)) return null
  const row = await get<User & { password_hash: string }>(
    'SELECT id, email, name, level, job, theme, active, client_id, password_hash FROM users WHERE email = ?',
    mail,
  )
  // Hash even when there is no such person, so the answer takes as long either way.
  const ok = verifyPassword(password, row?.password_hash ?? 's1$00$00')
  if (!row || !ok || !row.active || row.level === 'client') {
    await failed(tries)
    await allow(byEmail, 20, 600)
    await allow(bySender, 30, 600)
    // Only the first few per sender are written down, so a flood cannot fill the disk.
    if (await allow(`sign-in-log:${from}`, 5, 600)) await audit(null, 'Sign-in failed', mail)
    return null
  }
  await run('DELETE FROM sign_in_tries WHERE key = ?', tries)
  const t = now()
  await run('DELETE FROM sessions WHERE expires_at <= ? OR COALESCE(last_seen_at, created_at) <= ?', t, ago(IDLE_MS))
  await run('UPDATE users SET last_sign_in_at = ? WHERE id = ?', t, row.id)
  await startSession(row.id)
  const { password_hash: _drop, ...user } = row
  await audit(user, 'Signed in')
  return user
}

export async function signOut(): Promise<void> {
  const jar = await cookies()
  const token = jar.get(cookieName())?.value
  if (token) await run('DELETE FROM sessions WHERE id = ?', sha(token))
  // With the attributes it was set with: a browser refuses to clear a __Host- cookie by a deletion without Secure.
  jar.delete({ name: cookieName(), httpOnly: true, sameSite: 'lax', secure: secure(), path: '/' })
}

/** The signed-in person, or null. Reads the cookie; safe to call from any page, layout or action. */
export async function currentUser(): Promise<User | null> {
  const jar = await cookies()
  const token = jar.get(cookieName())?.value
  if (!token) return null
  const id = sha(token)
  const row = await get<User & { seen: string }>(
    `SELECT u.id, u.email, u.name, u.level, u.job, u.theme, u.active, u.client_id,
            COALESCE(s.last_seen_at, s.created_at) AS seen
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > ? AND COALESCE(s.last_seen_at, s.created_at) > ? AND u.active = 1`,
    id,
    now(),
    ago(IDLE_MS),
  )
  if (!row) return null
  const { seen, ...user } = row
  if (seen <= ago(SEEN_EVERY_MS)) await run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', now(), id)
  return user
}

/** Ends every session of one person (after their level or access changes). */
export async function endSessionsOf(userId: string): Promise<void> {
  await run('DELETE FROM sessions WHERE user_id = ?', userId)
}

/** Ends every session of this person except the one making the request. Returns how many were ended. */
export async function endOtherSessions(userId: string): Promise<number> {
  const token = (await cookies()).get(cookieName())?.value
  return (await run('DELETE FROM sessions WHERE user_id = ? AND id != ?', userId, token ? sha(token) : '')).changes
}

/** True when this person must choose a new password before doing anything else. */
export async function mustChange(user: { id: string }): Promise<boolean> {
  return ((await get<{ must_change: number }>('SELECT must_change FROM users WHERE id = ?', user.id))?.must_change ?? 0) === 1
}

/** When this person last signed in, and when their password was last set (ISO times, or null). */
export async function accountFacts(
  userId: string,
): Promise<{ last_sign_in_at: string | null; password_changed_at: string | null; sessions: number }> {
  const u = await get<{ last_sign_in_at: string | null; password_changed_at: string | null }>(
    'SELECT last_sign_in_at, password_changed_at FROM users WHERE id = ?',
    userId,
  )
  const s = await get<{ n: number }>(
    'SELECT count(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ? AND COALESCE(last_seen_at, created_at) > ?',
    userId, now(), ago(IDLE_MS),
  )
  return { last_sign_in_at: u?.last_sign_in_at ?? null, password_changed_at: u?.password_changed_at ?? null, sessions: s?.n ?? 0 }
}

/**
 * The signed-in person changes their own password: the current one must match and the new one must pass the rule.
 * Clears `must_change` and ends their other sessions (this one stays signed in).
 */
export async function changePassword(user: User, current: string, next: string): Promise<Result> {
  if (typeof current !== 'string' || typeof next !== 'string' || current.length > 200) {
    return { ok: false, error: 'Fill in both passwords.' }
  }
  const row = await get<{ password_hash: string; email: string; name: string }>(
    'SELECT password_hash, email, name FROM users WHERE id = ? AND active = 1',
    user.id,
  )
  if (!row || !verifyPassword(current, row.password_hash)) return { ok: false, error: 'Your current password is not right.' }
  if (next === current) return { ok: false, error: 'Choose a password different from the one you have now.' }
  const refused = checkPassword(next, row)
  if (refused) return { ok: false, error: refused }
  await run('UPDATE users SET password_hash = ?, must_change = 0, password_changed_at = ? WHERE id = ?', hashPassword(next), now(), user.id)
  await endOtherSessions(user.id)
  await audit(user, 'Changed password')
  return { ok: true, data: null }
}

/**
 * Sets someone's password for them (an admin setting one, or a reset link being used). Applies the rule,
 * ends all of that person's sessions, and sets `must_change` as asked (true when someone else chose it).
 * The caller checks who may do this.
 */
export async function setPasswordFor(userId: string, next: string, opts: { mustChange: boolean }): Promise<Result> {
  const row = await get<{ email: string; name: string }>('SELECT email, name FROM users WHERE id = ?', userId)
  if (!row) return { ok: false, error: 'That person no longer exists.' }
  const refused = checkPassword(next, row)
  if (refused) return { ok: false, error: refused }
  await run(
    'UPDATE users SET password_hash = ?, must_change = ?, password_changed_at = ? WHERE id = ?',
    hashPassword(next), opts.mustChange ? 1 : 0, now(), userId,
  )
  await endSessionsOf(userId)
  return { ok: true, data: null }
}

/** True while the studio has no people at all: the first visitor makes the first admin at /setup. */
export async function noPeopleYet(): Promise<boolean> {
  return ((await get<{ n: number }>('SELECT count(*) AS n FROM users'))?.n ?? 0) === 0
}
