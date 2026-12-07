'use client'
// Deliverables' quiet controls (Admin and Manager): "Add deliverable" (on a Retainer into the Cycle being viewed, with
// "Repeats every cycle"), "Edit" on a row (the same fields, its notes whole, and a correction of the rounds used) with
// "Archive deliverable" inside it, and "Restore" on an archived one.
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { addDeliverableTo, archiveDeliverableNow, editDeliverable, restoreDeliverableNow } from '@/app/projects/[code]/workstream-actions'
import type { Person, StageView } from './types'
import s from './workstream.module.css'

type Now = { name: string; description: string | null; stage_id: string | null; owner_id: string | null; due_on: string | null; rounds_agreed: number; rounds_used: number; recurring: boolean }

const num = (v: FormDataEntryValue | null) => (v === null || String(v).trim() === '' ? undefined : Number(v))

function Fields({ key0, now, stages, people, retainer, edit }: { key0: string; now?: Now; stages: StageView[]; people: Person[]; retainer: boolean; edit: boolean }) {
  return (
    <div className="fields">
      <div className="field">
        <label htmlFor={`${key0}-name`}>Deliverable</label>
        <input id={`${key0}-name`} name="name" maxLength={120} defaultValue={now?.name ?? ''} />
      </div>
      <div className="field">
        <label htmlFor={`${key0}-stage`}>Made in</label>
        <select id={`${key0}-stage`} name="stage" defaultValue={now?.stage_id ?? ''}>
          <option value="">No Stage</option>
          {stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${key0}-owner`}>Owner</label>
        <select id={`${key0}-owner`} name="owner" defaultValue={now?.owner_id ?? ''}>
          <option value="">Not assigned yet</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${key0}-due`}>Due date</label>
        <input id={`${key0}-due`} name="due" type="date" defaultValue={now?.due_on ?? ''} />
      </div>
      <div className="field">
        <label htmlFor={`${key0}-agreed`}>Revision rounds agreed</label>
        <input id={`${key0}-agreed`} name="agreed" type="number" min={0} max={20} defaultValue={now?.rounds_agreed ?? 2} />
      </div>
      {edit ? (
        <div className="field">
          <label htmlFor={`${key0}-used`}>Revision rounds used</label>
          <input id={`${key0}-used`} name="used" type="number" min={0} max={99} defaultValue={now?.rounds_used ?? 0} />
        </div>
      ) : null}
      {retainer ? (
        <label className={s.check}>
          <input type="checkbox" name="recurring" defaultChecked={now?.recurring ?? false} /> Repeats every cycle
        </label>
      ) : null}
      <div className="field" style={{ gridColumn: '1 / -1' }}>
        <label htmlFor={`${key0}-notes`}>Notes</label>
        <textarea id={`${key0}-notes`} name="notes" maxLength={5000} rows={3} defaultValue={now?.description ?? ''} />
      </div>
    </div>
  )
}

export function AddDeliverable({ workstreamId, name, cycleId, stages, people, retainer }: {
  workstreamId: string
  name: string
  cycleId: string | null
  stages: StageView[]
  people: Person[]
  retainer: boolean
}) {
  return (
    <Dialog title={`Add a deliverable to ${name}`} trigger="Add deliverable" triggerClass="textbtn">
      <AddForm workstreamId={workstreamId} cycleId={cycleId} stages={stages} people={people} retainer={retainer} />
    </Dialog>
  )
}

function AddForm({ workstreamId, cycleId, stages, people, retainer }: { workstreamId: string; cycleId: string | null; stages: StageView[]; people: Person[]; retainer: boolean }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const input = {
          name: String(f.get('name') ?? ''),
          description: String(f.get('notes') ?? '').trim() || null,
          stageId: String(f.get('stage') ?? '') || null,
          ownerId: String(f.get('owner') ?? '') || null,
          dueOn: String(f.get('due') ?? '') || null,
          roundsAgreed: num(f.get('agreed')),
          ...(retainer ? { cycleId, recurring: f.get('recurring') === 'on' } : {}),
        }
        act(() => addDeliverableTo(workstreamId, input), () => close())
      }}
    >
      <Fields key0={`add-${workstreamId}`} stages={stages} people={people} retainer={retainer} edit={false} />
      {retainer ? <p className="small" style={{ marginTop: 10 }}>It goes into the cycle on screen.</p> : null}
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Add deliverable</button></p>
    </form>
  )
}

export function EditDeliverable({ id, now, stages, people, retainer }: { id: string; now: Now; stages: StageView[]; people: Person[]; retainer: boolean }) {
  return (
    <Dialog title={`Edit ${now.name}`} trigger="Edit" triggerClass="textbtn">
      <EditForm id={id} now={now} stages={stages} people={people} retainer={retainer} />
    </Dialog>
  )
}

function EditForm({ id, now, stages, people, retainer }: { id: string; now: Now; stages: StageView[]; people: Person[]; retainer: boolean }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          // Only what changed is sent, so the history records real changes only.
          const next = {
            name: String(f.get('name') ?? ''),
            description: String(f.get('notes') ?? '').trim() || null,
            stageId: String(f.get('stage') ?? '') || null,
            ownerId: String(f.get('owner') ?? '') || null,
            dueOn: String(f.get('due') ?? '') || null,
            roundsAgreed: num(f.get('agreed')),
            roundsUsed: num(f.get('used')),
            recurring: f.get('recurring') === 'on',
          }
          const fields = {
            ...(next.name !== now.name ? { name: next.name } : {}),
            ...(next.description !== (now.description?.trim() || null) ? { description: next.description } : {}),
            ...(next.stageId !== now.stage_id ? { stageId: next.stageId } : {}),
            ...(next.ownerId !== now.owner_id ? { ownerId: next.ownerId } : {}),
            ...(next.dueOn !== now.due_on ? { dueOn: next.dueOn } : {}),
            ...(next.roundsAgreed !== now.rounds_agreed ? { roundsAgreed: next.roundsAgreed } : {}),
            ...(next.roundsUsed !== now.rounds_used ? { roundsUsed: next.roundsUsed } : {}),
            ...(retainer && next.recurring !== now.recurring ? { recurring: next.recurring } : {}),
          }
          act(() => editDeliverable(id, fields), () => close())
        }}
      >
        <Fields key0={`edit-${id}`} now={now} stages={stages} people={people} retainer={retainer} edit />
        <ActError error={error} />
        <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Save deliverable</button></p>
      </form>
      <div className={s.danger}>
        <button type="button" className="textbtn" disabled={pending} onClick={() => act(() => archiveDeliverableNow(id), () => close())}>Archive deliverable</button>
        <p className="small" style={{ marginTop: 4 }}>It leaves the lists; &ldquo;Show archived&rdquo; on this page brings it back.</p>
      </div>
    </>
  )
}

export function RestoreDeliverable({ id, name }: { id: string; name: string }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <button type="button" className="textbtn" disabled={pending} aria-label={`Restore ${name}`} onClick={() => act(() => restoreDeliverableNow(id))}>Restore</button>
      <ActError error={error} />
    </>
  )
}
