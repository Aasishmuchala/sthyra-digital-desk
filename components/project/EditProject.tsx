'use client'
// "Edit project" (Admin and Manager): the name, the priority, the Manager, the dates, and the brief, objectives, scope and
// assumptions. Only the fields that changed are sent, so an unchanged date is not recorded as a change.
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { saveProject } from '@/app/projects/actions'
import type { ProjectFields } from '@/lib/projects'
import { PRIORITIES, PRIORITIES_LABEL, type Priority } from '@/lib/domain'

export type ProjectText = {
  name: string
  priority: Priority
  owner_id: string | null
  start_on: string | null
  due_on: string | null
  brief: string | null
  objectives: string | null
  scope: string | null
  assumptions: string | null
}

const TEXTS = [
  ['brief', 'Brief'],
  ['objectives', 'Objectives'],
  ['scope', 'Scope'],
  ['assumptions', 'Assumptions'],
] as const

export function EditProject({ projectId, now, managers }: { projectId: string; now: ProjectText; managers: { id: string; name: string }[] }) {
  return (
    <Dialog title="Edit project" trigger="Edit project">
      <EditForm projectId={projectId} now={now} managers={managers} />
    </Dialog>
  )
}

function EditForm({ projectId, now, managers }: { projectId: string; now: ProjectText; managers: { id: string; name: string }[] }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const text = (k: string) => String(f.get(k) ?? '')
        const fields: ProjectFields = {}
        if (text('name').trim() !== now.name) fields.name = text('name')
        const priority = text('priority') as Priority
        if (priority !== now.priority) fields.priority = priority
        const owner = text('owner_id') || null
        if (owner !== now.owner_id) fields.owner_id = owner
        for (const k of ['start_on', 'due_on'] as const) if ((text(k) || null) !== now[k]) fields[k] = text(k) || null
        for (const [k] of TEXTS) if ((text(k).trim() || null) !== now[k]) fields[k] = text(k)
        act(() => saveProject(projectId, fields), () => close())
      }}
    >
      <div className="fields">
        <div className="field"><label htmlFor="e-name">Project name</label><input id="e-name" name="name" required maxLength={200} defaultValue={now.name} /></div>
        <div className="field">
          <label htmlFor="e-priority">Priority</label>
          <select id="e-priority" name="priority" defaultValue={now.priority}>
            {PRIORITIES.map((k) => <option key={k} value={k}>{PRIORITIES_LABEL[k]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="e-owner">Manager</label>
          <select id="e-owner" name="owner_id" defaultValue={now.owner_id ?? ''}>
            <option value="">No manager</option>
            {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="e-start">Start date</label><input id="e-start" name="start_on" type="date" defaultValue={now.start_on ?? ''} /></div>
        <div className="field"><label htmlFor="e-due">Target date</label><input id="e-due" name="due_on" type="date" defaultValue={now.due_on ?? ''} /></div>
      </div>
      {TEXTS.map(([k, label]) => (
        <div key={k} className="field" style={{ marginTop: 18 }}>
          <label htmlFor={`e-${k}`}>{label}</label>
          <textarea id={`e-${k}`} name={k} rows={4} maxLength={5000} defaultValue={now[k] ?? ''} />
        </div>
      ))}
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Save project</button></p>
    </form>
  )
}
