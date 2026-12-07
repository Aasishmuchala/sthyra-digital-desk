'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { get, newId, now, run, tx } from '@/lib/db'
import { endSessionsOf, hashPassword } from '@/lib/auth'
import { checkPassword } from '@/lib/password'
import { kick } from '@/lib/notify'
import { STUDIO, queueEmail } from '@/lib/notify/mail'
import { liveToken, newToken } from '@/lib/notify/tokens'
import { senderAddress } from '@/lib/security/sender'

export type AskState = { done: boolean; error: string | null }
export type ChooseState = { error: string | null }

const SAME = 'If that address has a login, we have sent it a link.'
const PER_HOUR = 3

/** "Forgotten your password?": always the same answer, whether or not the address has a login. */
export async function askForLink(_prev: AskState, form: FormData): Promise<AskState> {
  const raw = form.get('email')
  if (typeof raw !== 'string' || raw.length > 320 || !raw.includes('@')) return { done: false, error: 'Enter the email address you sign in with.' }
  const email = raw.trim().toLowerCase()
  const head = await headers()
  const sender = senderAddress(head.get('x-forwarded-for'), head.get('x-real-ip'), 'local').slice(0, 100)
  try {
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
    await run('DELETE FROM reset_asks WHERE at < ?', new Date(Date.now() - 86_400_000).toISOString())
    const byEmail = (await get<{ n: number }>('SELECT count(*) AS n FROM reset_asks WHERE email = ? AND at > ?', email, hourAgo))?.n ?? 0
    const bySender = (await get<{ n: number }>('SELECT count(*) AS n FROM reset_asks WHERE sender = ? AND at > ?', sender, hourAgo))?.n ?? 0
    // Over the limit: the same answer, and nothing sent.
    if (byEmail >= PER_HOUR || bySender >= PER_HOUR) return { done: true, error: null }
    await run('INSERT INTO reset_asks (id, at, email, sender) VALUES (?, ?, ?, ?)', newId(), now(), email, sender)
    const u = await get<{ id: string; name: string; email: string; active: number }>('SELECT id, name, email, active FROM users WHERE email = ?', email)
    if (u && u.active) {
      const id = await queueEmail({
        toEmail: u.email,
        toName: u.name,
        kind: 'reset',
        subject: `Choose a new password for the ${STUDIO} desk`,
        paragraphs: [
          `Someone asked for a new password for this address on the ${STUDIO} desk. To choose one, open the link below. It works once, within the next hour.`,
          'If it was not you, ignore this email. Your password has not changed.',
        ],
        href: await newToken(u.id, 'reset'),
        linkLabel: 'Choose a new password',
      })
      if (id) await kick()
    }
  } catch {
    // The answer never tells whether anything happened.
  }
  return { done: true, error: null }
}

/** The page behind a reset or invitation link: set the password, use up the link, end every session, go to sign in. */
export async function chooseNewPassword(_prev: ChooseState, form: FormData): Promise<ChooseState> {
  const token = form.get('token')
  const one = form.get('password')
  const two = form.get('again')
  if (typeof token !== 'string' || typeof one !== 'string' || typeof two !== 'string') return { error: 'That did not make sense.' }
  const live = await liveToken(token)
  if (!live) return { error: 'This link has expired or has been used. Ask for a new one.' }
  const problem = checkPassword(one, { email: live.email, name: live.name })
  if (problem) return { error: problem }
  if (one !== two) return { error: 'The two passwords are not the same.' }
  const ok = await tx(async () => {
    const used = await run('UPDATE reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL', now(), live.id)
    if (used.changes !== 1) return false
    await run('UPDATE users SET password_hash = ?, must_change = 0, password_changed_at = ? WHERE id = ?', hashPassword(one), now(), live.user_id)
    // Any other link still waiting for this person is no longer needed.
    await run('UPDATE reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', now(), live.user_id)
    return true
  })
  if (!ok) return { error: 'This link has expired or has been used. Ask for a new one.' }
  await endSessionsOf(live.user_id)
  redirect('/sign-in')
}
