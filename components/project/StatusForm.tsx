'use client'
// The Project status, set by hand (Admin and Manager). At rest it is the mock-up's labelled select and nothing else.
// Choosing another status opens a small dialog that asks why (optional) and saves; shutting it without saving puts
// the select back. Any status to any other; the day is stamped by setProjectStatus.
import { useRef, useState } from 'react'
import { PROJECT_STATUSES, PROJECT_STATUSES_LABEL, type ProjectStatus } from '@/lib/domain'
import { setStatus } from '@/app/projects/actions'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'

export function StatusForm({ projectId, status }: { projectId: string; status: ProjectStatus }) {
  const [next, setNext] = useState<ProjectStatus | null>(null)
  const select = useRef<HTMLSelectElement>(null)
  return (
    <div className="field" style={{ width: 180 }}>
      <label htmlFor="p-status">Project status</label>
      <select
        id="p-status"
        ref={select}
        value={next ?? status}
        onChange={(e) => {
          const to = e.target.value as ProjectStatus
          setNext(to === status ? null : to)
        }}
      >
        {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{PROJECT_STATUSES_LABEL[s]}</option>)}
      </select>
      {next ? (
        <Dialog
          key={next}
          title={`Change the status to ${PROJECT_STATUSES_LABEL[next]}`}
          trigger={null}
          startOpen
          closeLabel="Cancel"
          onClosed={() => {
            setNext(null)
            select.current?.focus()
          }}
        >
          <Why projectId={projectId} next={next} />
        </Dialog>
      ) : null}
    </div>
  )
}

function Why({ projectId, next }: { projectId: string; next: ProjectStatus }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const note = String(new FormData(e.currentTarget).get('note') ?? '')
        act(() => setStatus(projectId, next, note), () => close())
      }}
    >
      <div className="field">
        <label htmlFor="p-status-note">Status note</label>
        <input id="p-status-note" name="note" maxLength={500} placeholder="Why, in a line" />
      </div>
      <p className="small" style={{ marginTop: 10 }}>Optional. It shows under the status in About.</p>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Save status</button></p>
    </form>
  )
}
