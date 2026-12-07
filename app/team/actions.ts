'use server'
// The Team screen's actions: the Admin's people management over lib/people.ts. Each is one library call; a change
// shows on /team and in Settings' People list, and an invite or a resend in Settings' Outbox.
import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import * as people from '@/lib/people'
import type { Department } from '@/lib/domain'
import type { Result } from '@/lib/types'

const NO: Result<never> = { ok: false, error: 'You cannot do that.' }
const done = <T,>(r: Result<T>): Result<T> => {
  if (r.ok) { revalidatePath('/team'); revalidatePath('/settings'); revalidatePath('/settings/outbox') }
  return r
}

/** "Invite person": a new login and its one-time set-password link (also emailed). */
export async function invitePerson(input: { name: string; email: string; job: string; phone: string; level: string; departments: Department[] }): Promise<Result<{ link: string }>> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.addPerson(me, input))
}
export async function changeLevel(userId: string, level: string): Promise<Result> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.changeLevel(me, userId, level))
}
export async function setDepartments(userId: string, departments: Department[]): Promise<Result> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.setDepartments(me, userId, departments))
}
export async function updateProfile(userId: string, input: { name: string; job: string; phone: string }): Promise<Result> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.updateProfile(me, userId, input))
}
export async function resendInvite(userId: string): Promise<Result<{ link: string }>> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.resendInvite(me, userId))
}
export async function cancelInvite(userId: string): Promise<Result> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.cancelInvite(me, userId))
}
