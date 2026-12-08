// "New task": a dialog that opens on '?new=1'. The Project is chosen first (a GET to '?new=1&project=<code>'; a
// Member is offered only their own Projects), then the rest of the form comes from taskFormOptions for that Project.
import type { TaskFormOptions } from '@/lib/tasks'
import { Dialog } from '@/components/ui/Dialog'
import { NewTaskForm } from './NewTaskForm'
import type { TaskQuery } from './query'
import s from './tasks.module.css'

export function NewTask({
  q,
  open,
  projects,
  options,
  viewerId,
  after,
  canRepeat,
}: {
  q: TaskQuery
  open: boolean
  projects: { code: string; name: string }[]
  options: TaskFormOptions | null
  viewerId: string
  /** The view to land on after a save, with '?t=' or '&t=' left to add. */
  after: string
  /** An Admin or a Manager: a Retainer's task may be set to repeat every cycle. */
  canRepeat: boolean
}) {
  return (
    <Dialog title="New task" trigger="New task" triggerClass="btn solid" startOpen={open}>
      <form method="get" action="/tasks" aria-label="Choose the project" className={s.inline} style={{ marginTop: 0 }}>
        <input type="hidden" name="new" value="1" />
        {q.view ? <input type="hidden" name="view" value={q.view} /> : null}
        {q.who ? <input type="hidden" name="who" value={q.who} /> : null}
        {q.category ? <input type="hidden" name="category" value={q.category} /> : null}
        <div className={`field ${s.grow}`}>
          <label htmlFor="nt-project">Project</label>
          <select id="nt-project" name="project" defaultValue={options?.project.code ?? ''} required>
            <option value="" disabled>Choose a project</option>
            {projects.map((p) => (
              <option key={p.code} value={p.code}>{p.code} · {p.name}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn sm">{options ? 'Change project' : 'Next'}</button>
      </form>
      {options ? (
        <NewTaskForm options={options} viewerId={viewerId} category={q.category ?? null} after={after} canRepeat={canRepeat} />
      ) : (
        <p className="small" style={{ marginTop: 14 }}>Choose the project first. The workstreams, people and deliverables follow from it.</p>
      )}
    </Dialog>
  )
}
