'use server'

import { revalidatePath } from 'next/cache'
import { changePassword, currentUser, endOtherSessions } from '@/lib/auth'
import { actionUser } from '@/lib/guard'
import { MAX_LENGTH } from '@/lib/password'
import { setDigest, updateProfile } from '@/lib/people'

export type AccountState = { ok: boolean; message: string } | null

const NO = { ok: false, message: 'You cannot do that.' }

export async function changeMyPassword(_prev: AccountState, form: FormData): Promise<AccountState> {
  // currentUser, not actionUser: someone who must change their password has to be able to do exactly this.
  const user = await currentUser()
  if (!user) return NO
  const current = form.get('current')
  const next = form.get('next')
  const again = form.get('again')
  if (typeof current !== 'string' || typeof next !== 'string' || typeof again !== 'string' || !current || !next) {
    return { ok: false, message: 'Fill in every field.' }
  }
  if (next.length > MAX_LENGTH || again.length > MAX_LENGTH) return { ok: false, message: `Use at most ${MAX_LENGTH} characters.` }
  if (next !== again) return { ok: false, message: 'The two new passwords are not the same.' }
  const r = await changePassword(user, current, next)
  if (!r.ok) return { ok: false, message: r.error }
  revalidatePath('/account')
  return { ok: true, message: 'Your password is changed. You are still signed in here and signed out everywhere else.' }
}

export async function signOutElsewhere(_prev: AccountState, _form: FormData): Promise<AccountState> {
  const user = await actionUser()
  if (!user) return NO
  const n = await endOtherSessions(user.id)
  revalidatePath('/account')
  return {
    ok: true,
    message: n === 0 ? 'You were not signed in anywhere else.' : `Signed out of ${n} other ${n === 1 ? 'place' : 'places'}.`,
  }
}

export async function saveMyDetails(_prev: AccountState, form: FormData): Promise<AccountState> {
  const user = await currentUser()
  if (!user) return NO
  const name = form.get('name')
  const job = form.get('job')
  const phone = form.get('phone')
  if (typeof name !== 'string' || typeof job !== 'string' || typeof phone !== 'string') return { ok: false, message: 'Fill in every field.' }
  const r = await updateProfile(user, user.id, { name, job, phone })
  if (!r.ok) return { ok: false, message: r.error }
  revalidatePath('/account')
  return { ok: true, message: 'Your details are saved.' }
}

export async function saveMorningEmail(_prev: AccountState, form: FormData): Promise<AccountState> {
  const user = await currentUser()
  if (!user) return NO
  const on = form.get('digest') === 'on'
  const r = await setDigest(user, on)
  if (!r.ok) return { ok: false, message: r.error }
  revalidatePath('/account')
  return { ok: true, message: on ? 'The morning email is on.' : 'The morning email is off.' }
}
