'use server'

import { redirect } from 'next/navigation'
import { mustChange, signIn } from '@/lib/auth'
import { homeFor } from '@/lib/guard'

export type SignInState = { error: string | null }

const FAILED = 'That email and password do not match.'

export async function signInAction(_prev: SignInState, form: FormData): Promise<SignInState> {
  const email = form.get('email')
  const password = form.get('password')
  if (typeof email !== 'string' || typeof password !== 'string' || email.length > 320 || password.length > 200) {
    return { error: FAILED }
  }
  const user = await signIn(email, password)
  if (!user) return { error: FAILED }
  redirect((await mustChange(user)) ? '/account?first=1' : homeFor(user.level))
}
