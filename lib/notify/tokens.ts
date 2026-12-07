// One-time links for choosing a password: /reset/<token>. The token is only ever in the email; the
// database keeps its sha256, so a copy of the database cannot be used to take over an account.
import { createHash, randomBytes } from 'node:crypto'
import { get, now, run } from '@/lib/db'
import { deskLink } from './mail'

export type TokenKind = 'reset' | 'invite'

export const RESET_MINUTES = 60
export const INVITE_MINUTES = 7 * 24 * 60

const sha = (token: string) => createHash('sha256').update(token).digest('hex')

/**
 * A new link for this person. Answers the path, '/reset/<token>'. Every earlier unused link of theirs is used up
 * first, so only the newest one works.
 */
export async function newToken(userId: string, kind: TokenKind): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  const minutes = kind === 'invite' ? INVITE_MINUTES : RESET_MINUTES
  await run('UPDATE reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', now(), userId)
  await run(
    'INSERT INTO reset_tokens (id, user_id, kind, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, ?, NULL)',
    sha(token), userId, kind, now(), new Date(Date.now() + minutes * 60_000).toISOString(),
  )
  return `/reset/${token}`
}

/**
 * An invitation link for a new client or employee, valid 7 days, so they choose their own password and nobody
 * has to pass one on. Answers the full link when DESK_PUBLIC_URL is set, otherwise the path with a stand-in.
 */
export async function createInvite(userId: string): Promise<string> {
  return deskLink(await newToken(userId, 'invite'))
}

export type LiveToken = { id: string; kind: TokenKind; user_id: string; name: string; email: string }

/** The person a token belongs to, when it is unused, unexpired and their login is active. */
export async function liveToken(token: string): Promise<LiveToken | null> {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null
  const row = await get<LiveToken>(
    `SELECT t.id, t.kind, t.user_id, u.name, u.email FROM reset_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.id = ? AND t.used_at IS NULL AND t.expires_at > ? AND u.active = 1`,
    sha(token), now(),
  )
  return row ?? null
}
