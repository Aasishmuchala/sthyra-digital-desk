'use server'
// The Templates editor's actions: one library operation each (lib/templates.ts), then both Templates pages.
import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import * as templates from '@/lib/templates'
import type { DeliverableInput, MilestoneInput, StageInput, TaskInput } from '@/lib/templates'
import type { Category, WorkstreamKind } from '@/lib/domain'
import type { Result } from '@/lib/types'

const NO: Result<never> = { ok: false, error: 'You cannot do that.' }

/** On success: the list of Templates (its counts), every Template's own page, and the Enquiries page (its Won dialog
 * reads each Template's default kind). */
function done<T>(r: Result<T>): Result<T> {
  if (r.ok) {
    revalidatePath('/settings/templates')
    revalidatePath('/settings/templates/[category]', 'page')
    revalidatePath('/enquiries')
  }
  return r
}

export async function setKind(category: Category, kind: WorkstreamKind): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.setTemplateKind(u, category, kind))
}

// Stages
export async function addStage(category: Category, input: StageInput): Promise<Result<{ id: string }>> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.addTemplateStage(u, category, input))
}
export async function updateStage(stageId: string, patch: Partial<StageInput>): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.updateTemplateStage(u, stageId, patch))
}
export async function moveStage(stageId: string, toIndex: number): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.moveTemplateStage(u, stageId, toIndex))
}
export async function removeStage(stageId: string): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.archiveTemplateStage(u, stageId))
}

// Tasks (starter tasks and "First Cycle only" tasks)
export async function addTask(category: Category, input: TaskInput): Promise<Result<{ id: string }>> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.addTemplateTask(u, category, input))
}
export async function updateTask(taskId: string, patch: Partial<TaskInput>): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.updateTemplateTask(u, taskId, patch))
}
export async function removeTask(taskId: string): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.archiveTemplateTask(u, taskId))
}

// Deliverables
export async function addDeliverable(category: Category, input: DeliverableInput): Promise<Result<{ id: string }>> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.addTemplateDeliverable(u, category, input))
}
export async function updateDeliverable(id: string, patch: Partial<DeliverableInput>): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.updateTemplateDeliverable(u, id, patch))
}
export async function removeDeliverable(id: string): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.archiveTemplateDeliverable(u, id))
}

// Milestones
export async function addMilestone(category: Category, input: MilestoneInput): Promise<Result<{ id: string }>> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.addTemplateMilestone(u, category, input))
}
export async function updateMilestone(id: string, patch: Partial<MilestoneInput>): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.updateTemplateMilestone(u, id, patch))
}
export async function removeMilestone(id: string): Promise<Result> {
  const u = await actionUser('admin', 'manager')
  if (!u) return NO
  return done(await templates.archiveTemplateMilestone(u, id))
}
