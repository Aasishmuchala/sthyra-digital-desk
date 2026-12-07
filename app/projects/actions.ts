'use server'
// The Project page's changes, for Admin and Manager: Project status, the Agreed value, the Project's details, its
// People and Contacts, its notes, and archiving it. Each calls one operation in lib/ and refreshes the pages that show the change.
import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import { projectFor } from '@/lib/access'
import * as projects from '@/lib/projects'
import * as clients from '@/lib/clients'
import { setAgreedValue } from '@/lib/money'
import type { NoteKind, ProjectStatus } from '@/lib/domain'
import type { Result } from '@/lib/types'

const NO: Result<never> = { ok: false, error: 'You cannot do that.' }
const GONE: Result<never> = { ok: false, error: 'That was not found.' }

/** After a success: the Project's page and the list; the Dashboard and the Client's page when they show the change;
 * every list of tasks, dates and workload when the change reaches them (`lists`: the Project's status, details or
 * people, or the Project leaving them or coming back). */
const done = <T,>(r: Result<T>, also: { dashboard?: boolean; client?: boolean; lists?: boolean } = {}): Result<T> => {
  if (r.ok) {
    revalidatePath('/projects/[code]', 'page')
    revalidatePath('/projects')
    if (also.dashboard || also.lists) revalidatePath('/dashboard')
    if (also.client) revalidatePath('/clients/[id]', 'page')
    if (also.lists) {
      revalidatePath('/tasks')
      revalidatePath('/calendar')
      revalidatePath('/team')
    }
  }
  return r
}

export async function setStatus(projectId: string, status: ProjectStatus, note: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await projects.setProjectStatus(me, projectId, status, note), { client: true, lists: true })
}

export async function saveProject(projectId: string, fields: projects.ProjectFields): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await projects.updateProject(me, projectId, fields), { client: true, lists: true })
}

/** Archiving hides the Project from the Projects list, the calendar and everyone's tasks; nothing is deleted. */
export async function archiveProject(projectId: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await projects.archiveProject(me, projectId), { client: true, lists: true })
}

export async function restoreProject(projectId: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await projects.restoreProject(me, projectId), { client: true, lists: true })
}

export async function setValue(projectId: string, amount: number | null, monthly: boolean): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await setAgreedValue(me, projectId, amount, monthly), { client: true })
}

export async function addPerson(projectId: string, userId: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await projects.addMember(me, projectId, userId), { lists: true })
}

export async function removePerson(projectId: string, userId: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await projects.removeMember(me, projectId, userId), { lists: true })
}

export async function setContacts(projectId: string, contactIds: string[]): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await projects.setProjectContacts(me, projectId, contactIds), { client: true })
}

/** A note on this Project; it belongs to the Project's Client, so the Client is read from the Project, not the form. */
export async function addProjectNote(projectId: string, input: { kind: NoteKind; body: string; happenedOn: string }): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  const found = await projectFor(projectId, me)
  if (!found) return GONE
  return done(await clients.addNote(me, found.row.client_id, { ...input, projectId }), { client: true })
}

export async function archiveProjectNote(noteId: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await clients.archiveNote(me, noteId), { client: true })
}
