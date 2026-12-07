'use client'
// A Deliverable's state in its row. At rest it is the state's chip; when the viewer may move it, the chip is a button
// ("Deliverable state: With client. Change") that opens a small dialog with one button per state they may move it to
// (exactly `allowed_states` from the read) and an optional note for its history. A refusal stays in the dialog.
import { useState } from 'react'
import { DELIVERABLE_STATES_LABEL, type DeliverableState } from '@/lib/domain'
import { stateChipClass } from '@/components/ui/chipClass'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { setDeliverableStateNow } from '@/app/projects/[code]/workstream-actions'

export function DeliverableState({ id, name, state, allowed }: { id: string; name: string; state: DeliverableState; allowed: DeliverableState[] }) {
  const [open, setOpen] = useState(false)
  const label = DELIVERABLE_STATES_LABEL[state]
  if (allowed.length === 0) return <span className={stateChipClass(state)}>{label}</span>
  return (
    <>
      <button
        type="button"
        className={stateChipClass(state)}
        style={{ background: 'transparent', cursor: 'pointer' }}
        aria-haspopup="dialog"
        aria-label={`Deliverable state of ${name}: ${label}. Change`}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {open ? (
        <Dialog title={`Move ${name}`} trigger={null} startOpen closeLabel="Cancel" onClosed={() => setOpen(false)}>
          <Move id={id} state={state} allowed={allowed} />
        </Dialog>
      ) : null}
    </>
  )
}

function Move({ id, state, allowed }: { id: string; state: DeliverableState; allowed: DeliverableState[] }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const [note, setNote] = useState('')
  return (
    <div>
      <p className="small">Now {DELIVERABLE_STATES_LABEL[state]}. Moving it to Changes requested uses a Revision round.</p>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor={`dl-note-${id}`}>Note for its history</label>
        <input id={`dl-note-${id}`} value={note} maxLength={2000} placeholder="Optional" onChange={(e) => setNote(e.target.value)} />
      </div>
      <ActError error={error} />
      <div className="row" style={{ gap: 8, marginTop: 18 }}>
        {allowed.map((to) => (
          <button key={to} type="button" className="btn sm" disabled={pending} onClick={() => act(() => setDeliverableStateNow(id, to, note), () => close())}>
            {DELIVERABLE_STATES_LABEL[to]}
          </button>
        ))}
      </div>
    </div>
  )
}
