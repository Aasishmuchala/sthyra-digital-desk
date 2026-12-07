'use server'
// The Workstream sections' changes on the Project page: Stages, Blocked, Milestones, Deliverables and their states,
// Working-file links, and a Retainer's Cycles. Each action asks actionUser( itself, calls one operation in lib/, which
// makes the fine permission decision, refreshes the pages that show the change and answers the operation's Result.
import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import * as ws from '@/lib/workstreams'
import * as dl from '@/lib/deliverables'
import * as links from '@/lib/links'
import * as retainers from '@/lib/retainers'
import type { DeliverableState } from '@/lib/domain'
import type { Result } from '@/lib/types'

const NO: Result<never> = { ok: false, error: 'You cannot do that.' }

/** After a success: the Project's page, the list and the Dashboard; the Tasks screen and the calendar when asked. */
const done = <T,>(r: Result<T>, also: { tasks?: boolean; calendar?: boolean } = {}): Result<T> => {
  if (r.ok) {
    revalidatePath('/projects/[code]', 'page')
    revalidatePath('/projects')
    revalidatePath('/dashboard')
    if (also.tasks) revalidatePath('/tasks')
    if (also.calendar) revalidatePath('/calendar')
  }
  return r
}

// ---- the Workstream ---------------------------------------------------------------------------------------------

export async function addWorkstreamTo(projectId: string, input: ws.AddWorkstreamInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.addWorkstream(me, projectId, input), { tasks: true, calendar: true })
}

export async function editWorkstream(id: string, fields: ws.WorkstreamFields): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.updateWorkstream(me, id, fields), { calendar: true })
}

export async function archiveWorkstreamNow(id: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.archiveWorkstream(me, id), { tasks: true, calendar: true })
}

export async function restoreWorkstreamNow(id: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.restoreWorkstream(me, id), { tasks: true, calendar: true })
}

/** "Move to next stage" and "Make current" on a Fixed-scope Workstream: the Stage the page offered, exactly. A second
 * press from a page that is out of date finds the Workstream already there and changes nothing. */
export async function setStageNow(id: string, stageId: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.setStage(me, id, stageId), { tasks: true, calendar: true })
}

/** "Finish workstream", offered at the last Stage. */
export async function finishWorkstreamNow(id: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.finishWorkstream(me, id), { tasks: true, calendar: true })
}

export async function moveCycleStage(cycleId: string, stageId: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.setCycleStage(me, cycleId, stageId), { tasks: true, calendar: true })
}

export async function reopenWorkstreamNow(id: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.reopenWorkstream(me, id))
}

export async function blockWorkstreamNow(id: string, reason: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.blockWorkstream(me, id, reason))
}

export async function unblockWorkstreamNow(id: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.unblockWorkstream(me, id))
}

// ---- Stages -----------------------------------------------------------------------------------------------------

export async function addStageTo(workstreamId: string, name: string): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.addStage(me, workstreamId, name), { tasks: true })
}

export async function renameStageNow(stageId: string, name: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.renameStage(me, stageId, name), { tasks: true })
}

export async function moveStageTo(stageId: string, toIndex: number): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.moveStageOrder(me, stageId, toIndex), { tasks: true })
}

export async function skipStageNow(stageId: string, skipped: boolean): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.skipStage(me, stageId, skipped), { tasks: true })
}

// ---- Milestones -------------------------------------------------------------------------------------------------

export async function addMilestoneTo(workstreamId: string, input: ws.AddMilestoneInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.addMilestone(me, workstreamId, input), { calendar: true })
}

export async function editMilestone(id: string, patch: Partial<ws.MilestoneInput>): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.updateMilestone(me, id, patch), { calendar: true })
}

export async function setMilestoneDoneNow(id: string, isDone: boolean): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.setMilestoneDone(me, id, isDone), { calendar: true })
}

export async function archiveMilestoneNow(id: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await ws.archiveMilestone(me, id), { calendar: true })
}

// ---- Deliverables -----------------------------------------------------------------------------------------------

/** A Member may move a Deliverable they work on, within their narrower set; lib/deliverables.ts decides. */
export async function setDeliverableStateNow(id: string, to: DeliverableState, note: string): Promise<Result<{ outOfScope: boolean }>> {
  const me = await actionUser()
  if (!me) return NO
  return done(await dl.setDeliverableState(me, id, to, note), { calendar: true })
}

export async function addDeliverableTo(workstreamId: string, input: dl.AddDeliverableInput): Promise<Result<{ id: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await dl.addDeliverable(me, workstreamId, input), { tasks: true, calendar: true })
}

export async function editDeliverable(id: string, fields: dl.UpdateDeliverableInput): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await dl.updateDeliverable(me, id, fields), { tasks: true, calendar: true })
}

export async function archiveDeliverableNow(id: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await dl.archiveDeliverable(me, id), { tasks: true, calendar: true })
}

export async function restoreDeliverableNow(id: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await dl.restoreDeliverable(me, id), { tasks: true, calendar: true })
}

// ---- Working-file links -----------------------------------------------------------------------------------------

/** A Member may add a link on a Project they are on. */
export async function addLinkTo(input: links.AddLinkInput): Promise<Result<{ id: string }>> {
  const me = await actionUser()
  if (!me) return NO
  return done(await links.addLink(me, input))
}

/** A Member may archive only a link they added. */
export async function archiveLinkNow(id: string): Promise<Result> {
  const me = await actionUser()
  if (!me) return NO
  return done(await links.archiveLink(me, id))
}

// ---- a Retainer -------------------------------------------------------------------------------------------------

export async function pauseRetainerNow(workstreamId: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await retainers.pauseRetainer(me, workstreamId))
}

export async function resumeRetainerNow(workstreamId: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await retainers.resumeRetainer(me, workstreamId))
}

export async function endRetainerNow(workstreamId: string): Promise<Result> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await retainers.endRetainer(me, workstreamId))
}

export async function startNextCycleNow(workstreamId: string): Promise<Result<{ id: string; month: string }>> {
  const me = await actionUser('admin', 'manager')
  if (!me) return NO
  return done(await retainers.startNextCycle(me, workstreamId), { tasks: true, calendar: true })
}
