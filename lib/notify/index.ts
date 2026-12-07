// Telling people things: a notice in the tool for each person, and an email when it matters.
// notify() never throws into the caller: a saved task must stay saved even if a notice cannot be written.
import { after } from 'next/server'
import { get, newId, now, run } from '@/lib/db'
import { flushOutbox, queueEmail } from './mail'

export { createInvite } from './tokens'
export { flushOutbox, emailConfigured } from './mail'

export type NoticeInput = {
  kind: string
  title: string
  body: string
  /** A path inside the desk, '/my-tasks'. */
  href: string
  /** Also email each person. */
  email?: boolean
}

/**
 * Starts sending. Inside a request it runs after the answer has gone (after() keeps a serverless function alive
 * until it is done); outside one (a script, the nightly job) it sends now. Never throws.
 */
export async function kick(): Promise<void> {
  try {
    after(() => flushOutbox())
    return
  } catch {
    // Not inside a request: after() is unavailable here.
  }
  try {
    await flushOutbox()
  } catch {
    // flushOutbox never throws; this is belt and braces.
  }
}

/** A notice for each active person in `userIds` (blanks and repeats ignored), and an email each when `email` is true. */
export async function notify(userIds: (string | null | undefined)[], n: NoticeInput): Promise<void> {
  try {
    const ids = [...new Set(userIds.filter((x): x is string => typeof x === 'string' && x.length > 0))]
    const href = n.href.startsWith('/') && !n.href.startsWith('//') ? n.href : '/'
    let queued = false
    for (const id of ids) {
      try {
        const u = await get<{ id: string; name: string; email: string; active: number }>('SELECT id, name, email, active FROM users WHERE id = ?', id)
        if (!u || !u.active) continue
        await run(
          'INSERT INTO notices (id, user_id, at, kind, title, body, href, read_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
          newId(), u.id, now(), n.kind, n.title.slice(0, 200), n.body.slice(0, 2000), href,
        )
        if (n.email && await queueEmail({ toEmail: u.email, toName: u.name, kind: n.kind, subject: n.title, paragraphs: [n.body], href, linkLabel: 'Open it in the desk' })) {
          queued = true
        }
      } catch {
        // One person's notice failing must not stop the others.
      }
    }
    if (queued) await kick()
  } catch {
    // Never into the caller.
  }
}

/** How many notices this person has not read. */
export async function unreadCount(userId: string): Promise<number> {
  try {
    return (await get<{ n: number }>('SELECT count(*) AS n FROM notices WHERE user_id = ? AND read_at IS NULL', userId))?.n ?? 0
  } catch {
    return 0
  }
}
