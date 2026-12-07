'use client'
// A Milestone's quiet controls (Admin and Manager): "Done" or "Not done", and "Edit" (name, date) with "Archive
// milestone" inside it. A Milestone has no restore, and the dialog says so.
import { useState } from 'react'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { archiveMilestoneNow, editMilestone, setMilestoneDoneNow } from '@/app/projects/[code]/workstream-actions'

export function MilestoneControls({ id, name, due_on, done }: { id: string; name: string; due_on: string | null; done: boolean }) {
  const { pending, error, act } = useAct()
  return (
    <span className="row" style={{ gap: '0 12px', display: 'inline-flex' }}>
      <button type="button" className="textbtn" disabled={pending} aria-label={`${done ? 'Reopen' : 'Mark done'}: ${name}`} onClick={() => act(() => setMilestoneDoneNow(id, !done))}>
        {done ? 'Reopen' : 'Mark done'}
      </button>
      <Dialog title={`Edit milestone ${name}`} trigger="Edit" triggerClass="textbtn">
        <EditForm id={id} name={name} due_on={due_on} />
      </Dialog>
      <ActError error={error} />
    </span>
  )
}

function EditForm({ id, name, due_on }: { id: string; name: string; due_on: string | null }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const [sure, setSure] = useState(false)
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          const next = { name: String(f.get('name') ?? ''), dueOn: String(f.get('due') ?? '') || null }
          act(() => editMilestone(id, { ...(next.name !== name ? { name: next.name } : {}), ...(next.dueOn !== due_on ? { dueOn: next.dueOn } : {}) }), () => close())
        }}
      >
        <div className="fields">
          <div className="field">
            <label htmlFor={`msn-${id}`}>Milestone</label>
            <input id={`msn-${id}`} name="name" defaultValue={name} maxLength={120} />
          </div>
          <div className="field">
            <label htmlFor={`msd-${id}`}>Date</label>
            <input id={`msd-${id}`} name="due" type="date" defaultValue={due_on ?? ''} />
          </div>
        </div>
        <ActError error={error} />
        <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Save milestone</button></p>
      </form>
      <div style={{ marginTop: 22, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
        {sure ? (
          <>
            <p className="small">An archived Milestone cannot be brought back from the screens. Add a new one if you need it again.</p>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <button type="button" className="btn sm" disabled={pending} onClick={() => act(() => archiveMilestoneNow(id), () => close())}>Yes, archive it</button>
              <button type="button" className="textbtn" onClick={() => setSure(false)}>Keep it</button>
            </div>
          </>
        ) : (
          <button type="button" className="textbtn" onClick={() => setSure(true)}>Archive milestone</button>
        )}
      </div>
    </>
  )
}
