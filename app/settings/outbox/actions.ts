'use server'

import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import { flushOutbox, requeue } from '@/lib/notify/mail'

export type ResendState = { ok: boolean; error: string | null } | null

/** "Send again" for a failed or held email. Admin only. */
export async function sendAgain(_prev: ResendState, form: FormData): Promise<ResendState> {
  const user = await actionUser('admin')
  if (!user) return { ok: false, error: 'You cannot do that.' }
  // A tampered call may send anything in place of the form.
  if (typeof (form as { get?: unknown } | null)?.get !== 'function') return { ok: false, error: 'That email is not in the outbox.' }
  const id = form.get('id')
  if (typeof id !== 'string' || id.length > 40) return { ok: false, error: 'That email is not in the outbox.' }
  const problem = await requeue(id)
  if (problem) return { ok: false, error: problem }
  await flushOutbox(5)
  revalidatePath('/settings/outbox')
  return { ok: true, error: null }
}
