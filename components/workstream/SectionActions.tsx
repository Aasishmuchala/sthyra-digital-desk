'use client'
// The buttons at the head of a Workstream's section (Admin and Manager): "Move to next stage" (it names the Stage the
// page offered, so a press from a page that is out of date moves nothing twice; on a Retainer it moves the Cycle being
// viewed), "Finish workstream" at the last Stage, "Reopen" once finished, "Mark as Blocked…" with what it waits for or
// "Clear blocked", and "Add milestone" (on a Retainer, into the Cycle being viewed, with "Repeats every cycle").
import { useState } from 'react'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import s from './workstream.module.css'
import {
  addMilestoneTo,
  blockWorkstreamNow,
  finishWorkstreamNow,
  moveCycleStage,
  reopenWorkstreamNow,
  setStageNow,
  unblockWorkstreamNow,
} from '@/app/projects/[code]/workstream-actions'

export function SectionActions({ id, name, move, cycleId, nextStageId, finished, blocked, retainer }: {
  id: string
  name: string
  /** A Retainer: its Milestone may repeat every Cycle. */
  retainer: boolean
  move: 'next' | 'finish' | 'cycle' | null
  /** The Cycle being viewed, on a Retainer. */
  cycleId: string | null
  nextStageId: string | null
  finished: boolean
  blocked: boolean
}) {
  const { pending, error, act } = useAct()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
      <div className="row" style={{ gap: 8 }}>
        {move === 'next' && nextStageId ? (
          <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => setStageNow(id, nextStageId))}>
            Move to next stage
          </button>
        ) : null}
        {move === 'finish' ? (
          <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => finishWorkstreamNow(id))}>
            Finish workstream
          </button>
        ) : null}
        {move === 'cycle' && cycleId && nextStageId ? (
          <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => moveCycleStage(cycleId, nextStageId))}>
            Move to next stage
          </button>
        ) : null}
        {finished ? (
          <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => reopenWorkstreamNow(id))}>Reopen</button>
        ) : null}
        {blocked ? (
          <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => unblockWorkstreamNow(id))}>Clear blocked</button>
        ) : (
          <Dialog title={`Mark ${name} as Blocked`} trigger="Mark as Blocked…" triggerClass="btn sm quiet">
            <BlockForm id={id} />
          </Dialog>
        )}
        <Dialog title={`Add a milestone to ${name}`} trigger="Add milestone" triggerClass="btn sm quiet">
          <MilestoneForm id={id} cycleId={cycleId} retainer={retainer} />
        </Dialog>
      </div>
      <ActError error={error} />
    </div>
  )
}

function BlockForm({ id }: { id: string }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const [reason, setReason] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        act(() => blockWorkstreamNow(id, reason), () => close())
      }}
    >
      <div className="field">
        <label htmlFor={`block-${id}`}>What it is waiting for</label>
        <input id={`block-${id}`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
      </div>
      <p className="small" style={{ marginTop: 10 }}>The Project&apos;s Manager and the Admins are told.</p>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Mark as Blocked</button></p>
    </form>
  )
}

function MilestoneForm({ id, cycleId, retainer }: { id: string; cycleId: string | null; retainer: boolean }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const input = {
          name: String(f.get('name') ?? ''),
          dueOn: String(f.get('due') ?? '') || null,
          cycleId,
          ...(retainer ? { recurring: f.get('recurring') === 'on' } : {}),
        }
        act(() => addMilestoneTo(id, input), () => close())
      }}
    >
      <div className="fields">
        <div className="field">
          <label htmlFor={`ms-name-${id}`}>Milestone</label>
          <input id={`ms-name-${id}`} name="name" maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor={`ms-due-${id}`}>Date</label>
          <input id={`ms-due-${id}`} name="due" type="date" />
        </div>
        {retainer ? (
          <label className={s.check}>
            <input type="checkbox" name="recurring" /> Repeats every cycle
          </label>
        ) : null}
      </div>
      {cycleId ? <p className="small" style={{ marginTop: 10 }}>It belongs to the cycle on screen.</p> : null}
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Add milestone</button></p>
    </form>
  )
}
