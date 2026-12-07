'use server'
// The Clients list's and a Client page's actions: one library operation each, then the pages that show the change.
import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import * as clients from '@/lib/clients'
import type { AddContactInput, AddNoteInput, CreateClientInput, UpdateClientInput, UpdateContactInput } from '@/lib/clients'
import type { Result } from '@/lib/types'

const NO: Result<never> = { ok: false, error: 'You cannot do that.' }

/** On success: the list and every Client's page (by its route, not by an id the browser sent); the Dashboard when a
 * count or the activity feed changes; the Enquiries page when a Contact changes (its forms list them). */
function done<T>(r: Result<T>, also: { dashboard?: boolean; enquiries?: boolean } = {}): Result<T> {
  if (r.ok) {
    revalidatePath('/clients')
    revalidatePath('/clients/[id]', 'page')
    if (also.dashboard) revalidatePath('/dashboard')
    if (also.enquiries) revalidatePath('/enquiries')
  }
  return r
}

export async function createClient(input: CreateClientInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.createClient(me, input), { dashboard: true })
}
export async function updateClient(id: string, patch: UpdateClientInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.updateClient(me, id, patch), { dashboard: true })
}
export async function archiveClient(id: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.archiveClient(me, id), { dashboard: true })
}
export async function restoreClient(id: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.restoreClient(me, id), { dashboard: true })
}

export async function addContact(clientId: string, input: AddContactInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.addContact(me, clientId, input), { enquiries: true })
}
export async function updateContact(clientId: string, contactId: string, patch: UpdateContactInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.updateContact(me, contactId, patch), { enquiries: true })
}
export async function archiveContact(clientId: string, contactId: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.archiveContact(me, contactId), { enquiries: true })
}

export async function addNote(clientId: string, input: AddNoteInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.addNote(me, clientId, input))
}
export async function archiveNote(clientId: string, noteId: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.archiveNote(me, noteId))
}
