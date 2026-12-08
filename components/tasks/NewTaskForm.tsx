'use client'
// The rest of "New task" once the Project is chosen: Workstream, title, assignee, Stage, Deliverable, priority, dates,
// estimated effort and, on a Retainer for an Admin or a Manager, "Repeats every cycle". Its choices come from
// taskFormOptions, so a Member is offered only themselves as the assignee.
// On a save the dialog shuts and the new task's panel opens.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { CATEGORIES_LABEL, PRIORITIES_LABEL, WORKSTREAM_KINDS_LABEL, type Priority } from '@/lib/domain'
import type { TaskFormOptions } from '@/lib/tasks'
import { useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { createTask } from '@/app/tasks/actions'

const PRIORITY_ORDER: Priority[] = ['urgent', 'high', 'normal', 'low']

export function NewTaskForm({
  options,
  viewerId,
  category,
  after,
  canRepeat,
}: {
  options: TaskFormOptions
  viewerId: string
  category: string | null
  after: string
  /** An Admin or a Manager: offered "Repeats every cycle" on a Retainer. */
  canRepeat: boolean
}) {
  const router = useRouter()
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const first = options.workstreams.find((w) => w.category === category) ?? options.workstreams[0]
  const [workstreamId, setWorkstreamId] = useState(first?.id ?? '')
  const ws = options.workstreams.find((w) => w.id === workstreamId)
  // A Retainer's Deliverables are its current Cycle's (and any with no Cycle).
  const deliverables = options.deliverables.filter((d) => d.workstream_id === workstreamId && (!ws?.cycle_id || !d.cycle_id || d.cycle_id === ws.cycle_id))
  const stages = options.stages.filter((x) => x.workstream_id === workstreamId)
  const repeatable = canRepeat && ws?.kind === 'retainer'
  const onlySelf = options.people.every((p) => p.id === viewerId)

  if (options.workstreams.length === 0) {
    return <p className="small" style={{ marginTop: 14 }}>This project has no workstream to add a task to.</p>
  }

  return (
    <form
      aria-label="The new task"
      style={{ marginTop: 18 }}
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const text = (k: string) => String(f.get(k) ?? '').trim()
        const hours = text('estimate')
        act(
          () =>
            createTask({
              workstreamId,
              title: text('title'),
              description: text('description') || null,
              assigneeId: text('assignee') || null,
              deliverableId: text('deliverable') || null,
              stageId: text('stage') || null,
              ...(repeatable ? { recurring: f.has('recurring') } : {}),
              priority: text('priority') as Priority,
              startOn: text('start') || null,
              dueOn: text('due') || null,
              estimateHours: hours === '' ? null : Number(hours),
            }),
          (made) => {
            close()
            router.push(`${after}t=${made.id}#task-detail`)
          },
        )
      }}
    >
      <div className="fields">
        <div className="field">
          <label htmlFor="nt-workstream">Workstream</label>
          <select id="nt-workstream" value={workstreamId} onChange={(e) => setWorkstreamId(e.target.value)}>
            {options.workstreams.map((w) => (
              <option key={w.id} value={w.id}>
                {CATEGORIES_LABEL[w.category]}{w.kind === 'retainer' ? ` · ${WORKSTREAM_KINDS_LABEL.retainer}` : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="nt-title">Title</label>
          <input id="nt-title" name="title" required maxLength={200} />
        </div>
        <div className="field">
          <label htmlFor="nt-assignee">Assignee</label>
          <select id="nt-assignee" name="assignee" defaultValue={onlySelf ? viewerId : ''}>
            {onlySelf ? null : <option value="">Nobody yet</option>}
            {options.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === viewerId ? `${p.name} (you)` : p.on_project ? p.name : `${p.name} (not on this project yet)`}
              </option>
            ))}
          </select>
          {onlySelf ? <span className="small">Members can give a new task only to themselves.</span> : null}
        </div>
        <div className="field">
          <label htmlFor="nt-stage">Stage</label>
          <select id="nt-stage" name="stage" key={workstreamId} defaultValue="">
            <option value="">None</option>
            {stages.map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="nt-deliverable">Deliverable</label>
          <select id="nt-deliverable" name="deliverable" key={workstreamId} defaultValue="">
            <option value="">None</option>
            {deliverables.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="nt-priority">Priority</label>
          <select id="nt-priority" name="priority" defaultValue="normal">
            {PRIORITY_ORDER.map((p) => (
              <option key={p} value={p}>{PRIORITIES_LABEL[p]}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="nt-start">Start date</label>
          <input id="nt-start" name="start" type="date" />
        </div>
        <div className="field">
          <label htmlFor="nt-due">Due date</label>
          <input id="nt-due" name="due" type="date" />
        </div>
        <div className="field">
          <label htmlFor="nt-estimate">Estimated effort in hours</label>
          <input id="nt-estimate" name="estimate" type="number" min={0} max={999.99} step={0.25} inputMode="decimal" />
        </div>
      </div>
      <div className="field" style={{ marginTop: 18 }}>
        <label htmlFor="nt-description">Description</label>
        <textarea id="nt-description" name="description" maxLength={5000} />
      </div>
      {repeatable ? (
        <label className="row" style={{ gap: 10, marginTop: 18 }}>
          <input type="checkbox" name="recurring" key={workstreamId} />
          Repeats every cycle
        </label>
      ) : null}
      <p className="small" style={{ marginTop: 12 }}>The person you give it to gets an email and a notice. Effort is optional: there is no time tracking.</p>
      <ActError error={error} />
      <p style={{ marginTop: 16 }}>
        <button type="submit" className="btn solid sm" disabled={pending}>Add task</button>
      </p>
    </form>
  )
}
