'use server'
// The Enquiries screen's actions: each checks the Level, makes one library call, and on success refreshes every page
// that shows an Enquiry (the board, the Clients list and the Client's page, the Dashboard's panel). Winning one also
// refreshes the Projects list. The library's Result comes back unchanged.
import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import * as enquiries from '@/lib/enquiries'
import { addNote } from '@/lib/clients'
import { today } from '@/lib/format'
import type { EnquiryStage } from '@/lib/domain'
import type { Result } from '@/lib/types'

const NO: Result<never> = { ok: false, error: 'You cannot do that.' }
const GONE: Result<never> = { ok: false, error: 'That was not found.' }

const done = <T,>(r: Result<T>, clientId?: string | null, won = false): Result<T> => {
  if (r.ok) {
    revalidatePath('/enquiries')
    revalidatePath('/clients')
    if (clientId) revalidatePath(`/clients/${clientId}`)
    else revalidatePath('/clients/[id]', 'page')
    revalidatePath('/dashboard')
    if (won) revalidatePath('/projects')
  }
  return r
}

export async function addEnquiry(input: enquiries.CreateEnquiryInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await enquiries.createEnquiry(me, input), input?.clientId)
}

export async function editEnquiry(id: string, patch: enquiries.UpdateEnquiryInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await enquiries.updateEnquiry(me, id, patch))
}

export async function moveEnquiry(id: string, stage: EnquiryStage): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await enquiries.setEnquiryStage(me, id, stage))
}

export async function markLost(id: string, reason: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await enquiries.loseEnquiry(me, id, reason))
}

export async function markWon(id: string, input: enquiries.WinEnquiryInput): Promise<Result<{ projectId: string; code: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await enquiries.winEnquiry(me, id, input), null, true)
}

/** Refused for a Won Enquiry ('Archive the project instead.'): its Project is what gets archived. */
export async function archiveEnquiry(id: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await enquiries.archiveEnquiry(me, id))
}

export async function restoreEnquiry(id: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await enquiries.restoreEnquiry(me, id))
}

export async function addEnquiryNote(clientId: string, enquiryId: string, body: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  // addNote takes a note with no Enquiry too; this one is always on an Enquiry, so anything but an id names none.
  if (typeof enquiryId !== 'string' || !enquiryId) return GONE
  return done(await addNote(me, clientId, { kind: 'note', body, happenedOn: today(), enquiryId }), clientId)
}
