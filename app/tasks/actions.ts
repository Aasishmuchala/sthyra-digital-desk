'use server'
// The Tasks screen's actions: the signed-in person, then one library operation (lib/tasks.ts and lib/links.ts decide
// what each Level may do), then every page that shows tasks is refreshed. Each answers the operation's Result.
import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import * as tasks from '@/lib/tasks'
import * as links from '@/lib/links'
import type { TaskState } from '@/lib/domain'
import type { Result } from '@/lib/types'

const NO: Result<never> = { ok: false, error: 'You cannot do that.' }
const done = <T,>(r: Result<T>): Result<T> => {
  if (r.ok) {
    revalidatePath('/tasks')
    revalidatePath('/dashboard')
    revalidatePath('/calendar')
    revalidatePath('/team')
    revalidatePath('/projects/[code]', 'page')
  }
  return r
}

export async function createTask(input: tasks.CreateTaskInput): Promise<Result<{ id: string }>> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.createTask(me, input))
}
export async function updateTask(id: string, fields: tasks.TaskFields): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.updateTask(me, id, fields))
}
export async function assignTask(id: string, assigneeId: string | null): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.assignTask(me, id, assigneeId))
}
/** With `reviewerId` on a task already In review, this changes who reviews it. */
export async function setTaskState(id: string, state: TaskState, reviewerId?: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.setTaskState(me, id, state, { reviewerId }))
}
export async function archiveTask(id: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.archiveTask(me, id))
}
export async function restoreTask(id: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.restoreTask(me, id))
}
export async function addBlockedBy(taskId: string, blockedById: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.addBlockedBy(me, taskId, blockedById))
}
export async function removeBlockedBy(taskId: string, blockedById: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.removeBlockedBy(me, taskId, blockedById))
}
export async function addComment(taskId: string, body: string): Promise<Result<{ id: string }>> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.addComment(me, taskId, body))
}
export async function editComment(commentId: string, body: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.editComment(me, commentId, body))
}
export async function archiveComment(commentId: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.archiveComment(me, commentId))
}
export async function addChecklistItem(taskId: string, text: string): Promise<Result<{ id: string }>> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.addChecklistItem(me, taskId, text))
}
export async function toggleChecklistItem(itemId: string, isDone: boolean): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.toggleChecklistItem(me, itemId, isDone))
}
export async function removeChecklistItem(itemId: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await tasks.removeChecklistItem(me, itemId))
}
export async function addLink(input: links.AddLinkInput): Promise<Result<{ id: string }>> {
  const me = await actionUser()
  if (!me) return NO
  return done(await links.addLink(me, input))
}
export async function archiveLink(id: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await links.archiveLink(me, id))
}
