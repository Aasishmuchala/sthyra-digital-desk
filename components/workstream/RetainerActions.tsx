'use client'
// A Retainer's controls (Admin and Manager): "Pause retainer" or "Resume", "End retainer" behind a confirmation, and
// "Create it now" for next month's Cycle while the nightly job has not made it yet.
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { endRetainerNow, pauseRetainerNow, resumeRetainerNow, startNextCycleNow } from '@/app/projects/[code]/workstream-actions'

export function RetainerActions({ id, name, status }: { id: string; name: string; status: 'running' | 'paused' }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <div className="row" style={{ gap: 8, marginTop: 16 }}>
        {status === 'running' ? (
          <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => pauseRetainerNow(id))}>Pause retainer</button>
        ) : (
          <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => resumeRetainerNow(id))}>Resume</button>
        )}
        <Dialog title={`End the ${name} retainer`} trigger="End retainer" triggerClass="btn sm quiet" closeLabel="Cancel">
          <EndForm id={id} />
        </Dialog>
        <span className="small">Ending stops new cycles; nothing is deleted.</span>
      </div>
      <ActError error={error} />
    </>
  )
}

function EndForm({ id }: { id: string }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <div>
      <p>No more cycles are made after today, and it cannot be resumed. The cycles already made, their tasks and their Deliverables stay.</p>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}>
        <button type="button" className="btn solid" disabled={pending} onClick={() => act(() => endRetainerNow(id), () => close())}>Yes, end the retainer</button>
      </p>
    </div>
  )
}

export function CreateCycleNow({ id }: { id: string }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <button type="button" className="textbtn" disabled={pending} onClick={() => act(() => startNextCycleNow(id))}>Create it now</button>
      <ActError error={error} />
    </>
  )
}
