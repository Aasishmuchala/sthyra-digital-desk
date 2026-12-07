'use client'
// Working-file links: "Add link" (anyone on the Project: a label, the address, the Workstream it belongs to and, once
// one is chosen, "For": the whole Workstream or one of its Deliverables) and "Archive" on a link (your own; Admin and
// Manager any).
import { useState } from 'react'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { addLinkTo, archiveLinkNow } from '@/app/projects/[code]/workstream-actions'
import type { LinkTarget } from './types'

export function AddLink({ projectId, workstreams }: { projectId: string; workstreams: LinkTarget[] }) {
  return (
    <Dialog title="Add a working-file link" trigger="Add link" triggerClass="btn sm quiet">
      <AddForm projectId={projectId} workstreams={workstreams} />
    </Dialog>
  )
}

function AddForm({ projectId, workstreams }: { projectId: string; workstreams: LinkTarget[] }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const [wsId, setWsId] = useState('')
  const deliverables = workstreams.find((w) => w.id === wsId)?.deliverables ?? []
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const input = {
          projectId,
          label: String(f.get('label') ?? ''),
          url: String(f.get('url') ?? ''),
          workstreamId: String(f.get('workstream') ?? '') || null,
          deliverableId: String(f.get('deliverable') ?? '') || null,
        }
        act(() => addLinkTo(input), () => close())
      }}
    >
      <div className="fields">
        <div className="field">
          <label htmlFor="link-label">Label</label>
          <input id="link-label" name="label" maxLength={120} placeholder="Aranya identity" />
        </div>
        <div className="field">
          <label htmlFor="link-ws">Workstream</label>
          <select id="link-ws" name="workstream" value={wsId} onChange={(e) => setWsId(e.target.value)}>
            <option value="">The whole project</option>
            {workstreams.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>
        {deliverables.length > 0 ? (
          <div className="field">
            <label htmlFor="link-for">For</label>
            <select id="link-for" name="deliverable" key={wsId} defaultValue="">
              <option value="">The whole workstream</option>
              {deliverables.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
        ) : null}
      </div>
      <div className="field" style={{ marginTop: 18 }}>
        <label htmlFor="link-url">Address</label>
        <input id="link-url" name="url" type="url" inputMode="url" maxLength={2000} placeholder="https://www.figma.com/file/…" />
      </div>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Add link</button></p>
    </form>
  )
}

export function ArchiveLink({ id, title }: { id: string; title: string }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <button type="button" className="textbtn" disabled={pending} aria-label={`Archive link ${title}`} onClick={() => act(() => archiveLinkNow(id))}>Archive</button>
      <ActError error={error} />
    </>
  )
}
