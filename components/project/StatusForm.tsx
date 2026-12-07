'use client'
// The Project status, set by hand (Admin and Manager): a select, an optional note, and Save. Any status to any other;
// the day is stamped by setProjectStatus.
import { useState } from 'react'
import { PROJECT_STATUSES, PROJECT_STATUSES_LABEL, type ProjectStatus } from '@/lib/domain'
import { setStatus } from '@/app/projects/actions'
import { ActError, useAct } from '@/components/ui/useAct'

export function StatusForm({ projectId, status }: { projectId: string; status: ProjectStatus }) {
  const { pending, error, act } = useAct()
  const [saved, setSaved] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const f = new FormData(form)
        const next = String(f.get('status') ?? '') as ProjectStatus
        act(() => setStatus(projectId, next, String(f.get('note') ?? '')), () => {
          setSaved(`Saved as ${PROJECT_STATUSES_LABEL[next] ?? next}.`)
          const note = form.elements.namedItem('note')
          if (note instanceof HTMLInputElement) note.value = ''
        })
      }}
    >
      <div className="row" style={{ alignItems: 'flex-end', gap: 8 }}>
        <div className="field" style={{ width: 180 }}>
          <label htmlFor="p-status">Project status</label>
          <select id="p-status" name="status" defaultValue={status}>
            {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{PROJECT_STATUSES_LABEL[s]}</option>)}
          </select>
        </div>
        <div className="field" style={{ width: 240 }}>
          <label htmlFor="p-status-note">Status note</label>
          <input id="p-status-note" name="note" maxLength={500} placeholder="Why, in a line" />
        </div>
        <button className="btn" type="submit" disabled={pending}>Save status</button>
      </div>
      <ActError error={error} />
      {saved && !error ? <p className="small" role="status">{saved}</p> : null}
    </form>
  )
}
