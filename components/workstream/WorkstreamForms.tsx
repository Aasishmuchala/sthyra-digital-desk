'use client'
// The quiet controls at the foot of a Workstream's section (Admin and Manager): "Edit stages" (each Stage with what
// happens in it and when it is finished, as its Template says; rename, move up and down, skip or bring back, "Make
// current" on any live Stage that is not, add one) and "Edit workstream" (lead, start, and a Fixed-scope one's due
// date), with "Archive workstream" inside it behind a second press. "Make current" moves a Fixed-scope Workstream, or a
// Retainer's current Cycle, to that Stage, forward or back.
import { useState } from 'react'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import {
  addStageTo,
  archiveWorkstreamNow,
  editWorkstream,
  moveCycleStage,
  moveStageTo,
  renameStageNow,
  setStageNow,
  skipStageNow,
} from '@/app/projects/[code]/workstream-actions'
import type { Person, StageView } from './types'
import s from './workstream.module.css'

/** What "Make current" moves: the Workstream itself (Fixed-scope), a Retainer's current Cycle, or nothing (a finished
 * Workstream, a Retainer with no Cycle yet). */
export type MakeCurrent = { cycleId: string | null } | null

export function StagesDialog({ id, name, stages, currentId, makeCurrent }: {
  id: string
  name: string
  stages: StageView[]
  /** The Stage marked "Now": a Fixed-scope Workstream's, or a Retainer's current Cycle's. */
  currentId: string | null
  makeCurrent: MakeCurrent
}) {
  return (
    <Dialog title={`Stages of ${name}`} trigger="Edit stages" triggerClass="textbtn">
      <Stages id={id} stages={stages} currentId={currentId} makeCurrent={makeCurrent} />
    </Dialog>
  )
}

function Stages({ id, stages, currentId, makeCurrent }: { id: string; stages: StageView[]; currentId: string | null; makeCurrent: MakeCurrent }) {
  const { pending, error, act } = useAct()
  const [added, setAdded] = useState('')
  const makeNow = (stageId: string) =>
    act(() => (makeCurrent?.cycleId ? moveCycleStage(makeCurrent.cycleId, stageId) : setStageNow(id, stageId)))
  return (
    <div>
      <ol className={s.stageList}>
        {stages.map((x, i) => (
          <li key={x.id} className={s.stageItem}>
            <form
              className={s.stageName}
              onSubmit={(e) => {
                e.preventDefault()
                const to = String(new FormData(e.currentTarget).get('name') ?? '')
                act(() => renameStageNow(x.id, to))
              }}
            >
              <label className="sr" htmlFor={`st-${x.id}`}>Name of stage {i + 1}</label>
              <input id={`st-${x.id}`} name="name" defaultValue={x.name} maxLength={120} className={x.skipped ? s.struck : undefined} />
              <button type="submit" className="textbtn" disabled={pending} aria-label={`Rename stage ${i + 1}`}>Rename</button>
            </form>
            <span className={s.stageMoves}>
              {i > 0 ? (
                <button type="button" className="textbtn" disabled={pending} aria-label={`Move ${x.name} up`} onClick={() => act(() => moveStageTo(x.id, i - 1))}>Up</button>
              ) : null}
              {i < stages.length - 1 ? (
                <button type="button" className="textbtn" disabled={pending} aria-label={`Move ${x.name} down`} onClick={() => act(() => moveStageTo(x.id, i + 1))}>Down</button>
              ) : null}
              {x.id === currentId ? (
                <span className="small">Now</span>
              ) : (
                <>
                  {makeCurrent && !x.skipped ? (
                    <button type="button" className="textbtn" disabled={pending} aria-label={`Make ${x.name} current`} onClick={() => makeNow(x.id)}>Make current</button>
                  ) : null}
                  <button type="button" className="textbtn" disabled={pending} aria-label={`${x.skipped ? 'Bring back' : 'Skip'} ${x.name}`} onClick={() => act(() => skipStageNow(x.id, !x.skipped))}>
                    {x.skipped ? 'Bring back' : 'Skip'}
                  </button>
                </>
              )}
            </span>
            <StageNotes stage={x} />
          </li>
        ))}
      </ol>
      <form
        className={s.stageName}
        style={{ marginTop: 18 }}
        onSubmit={(e) => {
          e.preventDefault()
          act(() => addStageTo(id, added), () => setAdded(''))
        }}
      >
        <label className="sr" htmlFor={`st-new-${id}`}>New stage</label>
        <input id={`st-new-${id}`} value={added} maxLength={120} placeholder="New stage, added at the end" onChange={(e) => setAdded(e.target.value)} />
        <button type="submit" className="btn sm" disabled={pending}>Add stage</button>
      </form>
      <ActError error={error} />
      <p className="small" style={{ marginTop: 12 }}>A skipped Stage stays in the list, struck through, and is passed over by &ldquo;Move to next stage&rdquo;.</p>
    </div>
  )
}

/** What happens in a Stage and when it is finished, as its Template says; nothing when neither is written. */
export function StageNotes({ stage, className }: { stage: StageView; className?: string }) {
  if (!stage.what_happens && !stage.finished_when) return null
  return (
    <p className={`small ${className ?? s.stageNotes}`}>
      {stage.what_happens}
      {stage.what_happens && stage.finished_when ? ' · ' : null}
      {stage.finished_when ? <>Finished when: {stage.finished_when}</> : null}
    </p>
  )
}

export function EditWorkstream({ id, name, retainer, now, people }: {
  id: string
  name: string
  retainer: boolean
  now: { lead_id: string | null; start_on: string | null; due_on: string | null }
  people: Person[]
}) {
  return (
    <Dialog title={`Edit ${name}`} trigger="Edit workstream" triggerClass="textbtn">
      <EditForm id={id} retainer={retainer} now={now} people={people} />
    </Dialog>
  )
}

function EditForm({ id, retainer, now, people }: { id: string; retainer: boolean; now: { lead_id: string | null; start_on: string | null; due_on: string | null }; people: Person[] }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const [sure, setSure] = useState(false)
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          const fields = {
            leadId: String(f.get('lead') ?? '') || null,
            startOn: String(f.get('start') ?? '') || null,
            ...(retainer ? {} : { dueOn: String(f.get('due') ?? '') || null }),
          }
          act(() => editWorkstream(id, fields), () => close())
        }}
      >
        <div className="fields">
          <div className="field">
            <label htmlFor={`ws-lead-${id}`}>Led by</label>
            <select id={`ws-lead-${id}`} name="lead" defaultValue={now.lead_id ?? ''}>
              <option value="">Nobody yet</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`ws-start-${id}`}>Start date</label>
            <input id={`ws-start-${id}`} name="start" type="date" defaultValue={now.start_on ?? ''} />
          </div>
          {retainer ? null : (
            <div className="field">
              <label htmlFor={`ws-due-${id}`}>Due date</label>
              <input id={`ws-due-${id}`} name="due" type="date" defaultValue={now.due_on ?? ''} />
            </div>
          )}
        </div>
        <ActError error={error} />
        <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Save workstream</button></p>
      </form>
      <div className={s.danger}>
        {sure ? (
          <>
            <p className="small">Its section leaves this page, and its tasks leave the lists. Nothing is deleted: &ldquo;Show archived&rdquo; brings it back.</p>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button type="button" className="btn sm" disabled={pending} onClick={() => act(() => archiveWorkstreamNow(id), () => close())}>Yes, archive it</button>
              <button type="button" className="textbtn" onClick={() => setSure(false)}>Keep it</button>
            </div>
          </>
        ) : (
          <button type="button" className="textbtn" onClick={() => setSure(true)}>Archive workstream</button>
        )}
      </div>
    </>
  )
}
