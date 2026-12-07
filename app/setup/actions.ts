'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { hashPassword, signIn } from '@/lib/auth'
import { checkPassword, MAX_LENGTH } from '@/lib/password'
import { allow } from '@/lib/security/limit'
import { senderAddress } from '@/lib/security/sender'
import { DEFAULT_THEME } from '@/lib/themes'
import { get, newId, now, run, tx } from '@/lib/db'
import { MISSING_CODE, setupCodeMatches, setupCodeState } from './code'

export type SetupState = { error: string | null }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const TAKEN = 'This desk already has its first admin. Sign in instead.'
/** The advisory-lock key that lets only one /setup transaction at a time check for people and make the admin. */
const SETUP_LOCK = 7_415_001

/** Makes the first admin, only while there are no people at all, and signs them in. */
export async function makeFirstAdmin(_prev: SetupState, form: FormData): Promise<SetupState> {
  const name = form.get('name')
  const email = form.get('email')
  const password = form.get('password')
  const again = form.get('again')
  if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string' || typeof again !== 'string') {
    return { error: 'Fill in every field.' }
  }
  const who = name.trim()
  const mail = email.trim().toLowerCase()
  if (!who || who.length > 120) return { error: 'Write your name, up to 120 characters.' }
  if (mail.length > 320 || !EMAIL.test(mail)) return { error: 'Write a full email address, like you@sthyradigital.com.' }
  if (password.length > MAX_LENGTH || again.length > MAX_LENGTH) return { error: `Use at most ${MAX_LENGTH} characters.` }
  if (password !== again) return { error: 'The two passwords are not the same.' }
  const code = setupCodeState()
  if (code === 'missing') return { error: MISSING_CODE }
  if (code === 'ask') {
    // Every try counts, before the compare: ten in ten minutes from one sender, so the code cannot be guessed.
    const head = await headers()
    const sender = senderAddress(head.get('x-forwarded-for'), head.get('x-real-ip'), 'local').slice(0, 100)
    if (!(await allow(`setup-code:${sender}`, 10, 600))) return { error: 'Too many tries. Wait ten minutes and try again.' }
    if (!setupCodeMatches(form.get('code'))) return { error: 'That setup code is not right.' }
  }
  const refused = checkPassword(password, { email: mail, name: who })
  if (refused) return { error: refused }

  // Two people submitting at once: the transaction takes a fixed advisory lock first, then checks again.
  const hash = hashPassword(password)
  const made = await tx(async () => {
    await get('SELECT pg_advisory_xact_lock(?::bigint)', SETUP_LOCK)
    if (((await get<{ n: number }>('SELECT count(*) AS n FROM users'))?.n ?? 0) > 0) return false
    const t = now()
    await run(
      `INSERT INTO users (id, email, name, level, job, password_hash, theme, active, created_at, must_change, password_changed_at)
       VALUES (?, ?, ?, 'admin', NULL, ?, ?, 1, ?, 0, ?)`,
      newId(), mail, who, hash, DEFAULT_THEME, t, t,
    )
    return true
  })
  if (!made) return { error: TAKEN }
  const user = await signIn(mail, password)
  redirect(user ? '/dashboard' : '/sign-in')
}
