'use client'
// The task panel's controls, each over one action and drawn only when the page says the viewer may use it (the
// rights come from taskDetail's `can`). A refusal stays on screen in ActError, in the library's own words.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { PRIORITIES_LABEL, TASK_STATES, TASK_STATES_LABEL, type Priority, type TaskState } from '@/lib/domain'
import type { TaskFields } from '@/lib/tasks'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import {
  addBlockedBy, addChecklistItem, addComment, addLink, archiveComment, archiveLink, archiveTask, assignTask, createTask,
  editComment, removeBlockedBy, removeChecklistItem, restoreTask, setTaskState, toggleChecklistItem, updateTask,
} from '@/app/tasks/actions'
import s from './tasks.module.css'

const PRIORITY_ORDER: Priority[] = ['urgent', 'high', 'normal', 'low']

/** The panel's "State" select. */
export function StateControl({ taskId, state }: { taskId: string; state: TaskState }) {
  const { pending, error, act } = useAct()
  const [tries, setTries] = useState(0)
  return (
    <div className="field" style={{ width: 190 }}>
      <label htmlFor="td-state">State</label>
      <select
        id="td-state"
        key={`${state} ${tries}`}
        defaultValue={state}
        disabled={pending}
        style={{ minHeight: 36, padding: '6px 10px', fontSize: 14 }}
        onChange={(e) => {
          const to = e.target.value as TaskState
          act(async () => {
            const r = await setTaskState(taskId, to)
            if (!r.ok) setTries((n) => n + 1)
            return r
          })
        }}
      >
        {TASK_STATES.map((x) => <option key={x} value={x}>{TASK_STATES_LABEL[x]}</option>)}
      </select>
      <ActError error={error} />
    </div>
  )
}

/** The "Reviewer" select, on a task In review that the viewer may move. Its label is drawn by the page. */
export function ReviewerControl({ taskId, reviewerId, reviewers }: { taskId: string; reviewerId: string | null; reviewers: { id: string; name: string }[] }) {
  const { pending, error, act } = useAct()
  const [tries, setTries] = useState(0)
  return (
    <span className={s.inline} style={{ marginTop: 0 }}>
      <select
        id="td-reviewer"
        key={`${reviewerId ?? ''} ${tries}`}
        defaultValue={reviewerId ?? ''}
        disabled={pending}
        onChange={(e) => {
          const to = e.target.value
          if (!to) return
          act(async () => {
            const r = await setTaskState(taskId, 'in_review', to)
            if (!r.ok) setTries((n) => n + 1)
            return r
          })
        }}
      >
        {reviewerId ? null : <option value="" disabled>Nobody yet</option>}
        {reviewers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <ActError error={error} />
    </span>
  )
}

/** The "Assignee" select (Admin and Manager). Its label is drawn by the page, in the facts list. */
export function AssigneeControl({ taskId, assigneeId, people }: { taskId: string; assigneeId: string | null; people: { id: string; name: string }[] }) {
  const { pending, error, act } = useAct()
  const [tries, setTries] = useState(0)
  return (
    <span className={s.inline} style={{ marginTop: 0 }}>
      <select
        id="td-assignee"
        key={`${assigneeId ?? ''} ${tries}`}
        defaultValue={assigneeId ?? ''}
        disabled={pending}
        onChange={(e) => {
          const to = e.target.value || null
          act(async () => {
            const r = await assignTask(taskId, to)
            if (!r.ok) setTries((n) => n + 1)
            return r
          })
        }}
      >
        <option value="">Nobody</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <ActError error={error} />
    </span>
  )
}

export type EditValues = {
  title: string
  description: string
  priority: Priority
  deliverableId: string
  stageId: string
  /** Shown only when `canRepeat`. */
  recurring: boolean
  startOn: string
  dueOn: string
  estimate: string
}

type EditProps = {
  taskId: string
  values: EditValues
  deliverables: { id: string; name: string }[]
  /** The task's Workstream's Stages, in order. */
  stages: { id: string; name: string }[]
  /** "Repeats every cycle": a Retainer's task, for an Admin or a Manager. */
  canRepeat: boolean
}

/** "Edit task": the task's own fields. Only what changed is sent. */
export function EditTask(props: EditProps) {
  return (
    <Dialog title="Edit task" trigger="Edit task" triggerClass="btn sm quiet">
      <EditForm {...props} />
    </Dialog>
  )
}

function EditForm({ taskId, values, deliverables, stages, canRepeat }: EditProps) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      aria-label="The task's details"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const text = (k: Exclude<keyof EditValues, 'recurring'>) => String(f.get(k) ?? '').trim()
        const fields: TaskFields = {}
        if (text('title') !== values.title) fields.title = text('title')
        if (text('description') !== values.description) fields.description = text('description') || null
        if (text('priority') !== values.priority) fields.priority = text('priority') as Priority
        if (text('deliverableId') !== values.deliverableId) fields.deliverableId = text('deliverableId') || null
        if (text('stageId') !== values.stageId) fields.stageId = text('stageId') || null
        if (canRepeat && f.has('recurring') !== values.recurring) fields.recurring = f.has('recurring')
        if (text('startOn') !== values.startOn) fields.startOn = text('startOn') || null
        if (text('dueOn') !== values.dueOn) fields.dueOn = text('dueOn') || null
        if (text('estimate') !== values.estimate) fields.estimateHours = text('estimate') === '' ? null : Number(text('estimate'))
        if (Object.keys(fields).length === 0) return close()
        act(() => updateTask(taskId, fields), () => close())
      }}
    >
      <div className="fields">
        <div className="field">
          <label htmlFor="et-title">Title</label>
          <input id="et-title" name="title" required maxLength={200} defaultValue={values.title} />
        </div>
        <div className="field">
          <label htmlFor="et-priority">Priority</label>
          <select id="et-priority" name="priority" defaultValue={values.priority}>
            {PRIORITY_ORDER.map((p) => <option key={p} value={p}>{PRIORITIES_LABEL[p]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="et-deliverable">Deliverable</label>
          <select id="et-deliverable" name="deliverableId" defaultValue={values.deliverableId}>
            <option value="">None</option>
            {deliverables.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="et-stage">Stage</label>
          <select id="et-stage" name="stageId" defaultValue={values.stageId}>
            <option value="">None</option>
            {stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="et-start">Start date</label>
          <input id="et-start" name="startOn" type="date" defaultValue={values.startOn} />
        </div>
        <div className="field">
          <label htmlFor="et-due">Due date</label>
          <input id="et-due" name="dueOn" type="date" defaultValue={values.dueOn} />
        </div>
        <div className="field">
          <label htmlFor="et-estimate">Estimated effort in hours</label>
          <input id="et-estimate" name="estimate" type="number" min={0} max={999.99} step={0.25} inputMode="decimal" defaultValue={values.estimate} />
        </div>
      </div>
      {canRepeat ? (
        <label className="row" style={{ gap: 10, marginTop: 18 }}>
          <input type="checkbox" name="recurring" defaultChecked={values.recurring} />
          Repeats every cycle
        </label>
      ) : null}
      <div className="field" style={{ marginTop: 18 }}>
        <label htmlFor="et-description">Description</label>
        <textarea id="et-description" name="description" maxLength={5000} defaultValue={values.description} />
      </div>
      <ActError error={error} />
      <p style={{ marginTop: 16 }}>
        <button type="submit" className="btn solid sm" disabled={pending}>Save</button>
      </p>
    </form>
  )
}

export type SubtaskLine = { id: string; title: string; state: TaskState; assignee: string | null; canState: boolean; href: string }

/** Subtasks, one level deep: each title opens its own panel; a tick moves one to Done (or back to To do) where the
 * viewer may; "Add subtask" below. */
export function Subtasks({ parentId, workstreamId, subtasks, canAdd }: { parentId: string; workstreamId: string; subtasks: SubtaskLine[]; canAdd: boolean }) {
  const { pending, error, act } = useAct()
  const [title, setTitle] = useState('')
  return (
    <>
      {subtasks.length > 0 ? (
        <ul className={s.plain} aria-label="Subtasks of this task">
          {subtasks.map((t) => {
            const done = t.state === 'done'
            const words = (
              <>
                <Link href={t.href} className={done ? s.doneText : undefined}>{t.title}</Link>
                {t.assignee ? <span className="small">{t.assignee}</span> : null}
                {!done && t.state !== 'todo' ? <span className="chip mute">{TASK_STATES_LABEL[t.state]}</span> : null}
              </>
            )
            return (
              <li key={t.id} className={s.line}>
                {t.canState ? (
                  <>
                    <input
                      type="checkbox"
                      aria-label={`Done: ${t.title}`}
                      checked={done}
                      disabled={pending}
                      onChange={(e) => act(() => setTaskState(t.id, e.target.checked ? 'done' : 'todo'))}
                    />
                    {words}
                  </>
                ) : (
                  <>
                    {words}
                    <span className="small">{TASK_STATES_LABEL[t.state]}</span>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="small" style={{ marginTop: 10 }}>No subtasks.</p>
      )}
      <ActError error={error} />
      {canAdd ? (
        <form
          className={s.inline}
          aria-label="Add a subtask"
          onSubmit={(e) => {
            e.preventDefault()
            act(() => createTask({ workstreamId, parentId, title }), () => setTitle(''))
          }}
        >
          <div className={`field ${s.grow}`}>
            <label htmlFor="td-newsub">New subtask</label>
            <input id="td-newsub" required maxLength={200} value={title} placeholder="What else needs doing" onChange={(e) => setTitle(e.target.value)} />
          </div>
          <button type="submit" className="btn sm" disabled={pending}>Add subtask</button>
        </form>
      ) : null}
    </>
  )
}

export type ChecklistLine = { id: string; text: string; done: boolean }

/** The checklist: tick, remove and add where the viewer may (the assignee, a Manager or an Admin); else read-only. */
export function Checklist({ taskId, items, canChange }: { taskId: string; items: ChecklistLine[]; canChange: boolean }) {
  const { pending, error, act } = useAct()
  const [text, setText] = useState('')
  return (
    <>
      {items.length > 0 ? (
        <ul className={s.plain} aria-label="Checklist of this task">
          {items.map((i) => (
            <li key={i.id} className={s.line}>
              {canChange ? (
                <>
                  <label className="row" style={{ gap: 12 }}>
                    <input type="checkbox" checked={i.done} disabled={pending} onChange={(e) => act(() => toggleChecklistItem(i.id, e.target.checked))} />
                    <span className={i.done ? s.doneText : undefined}>{i.text}</span>
                  </label>
                  <button type="button" className={`btn sm quiet ${s.end}`} disabled={pending} aria-label={`Remove ${i.text}`} onClick={() => act(() => removeChecklistItem(i.id))}>
                    Remove
                  </button>
                </>
              ) : (
                <>
                  <span className={i.done ? s.doneText : undefined}>{i.text}</span>
                  {i.done ? <span className="small">Done</span> : null}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="small" style={{ marginTop: 10 }}>Nothing on the checklist.</p>
      )}
      <ActError error={error} />
      {canChange ? (
        <form
          className={s.inline}
          aria-label="Add to the checklist"
          onSubmit={(e) => {
            e.preventDefault()
            act(() => addChecklistItem(taskId, text), () => setText(''))
          }}
        >
          <div className={`field ${s.grow}`}>
            <label htmlFor="td-newitem">New checklist item</label>
            <input id="td-newitem" required maxLength={200} value={text} placeholder="Add an item" onChange={(e) => setText(e.target.value)} />
          </div>
          <button type="submit" className="btn sm" disabled={pending}>Add item</button>
        </form>
      ) : null}
    </>
  )
}

export type Related = { id: string; title: string; line: string }

/** "Blocked by": the tasks this one waits for, with Remove and Add where the viewer may edit the task. */
export function BlockedBy({ taskId, blockedBy, choices, canChange }: { taskId: string; blockedBy: Related[]; choices: { id: string; title: string }[]; canChange: boolean }) {
  const { pending, error, act } = useAct()
  const [pick, setPick] = useState('')
  return (
    <div>
      <p className="lbl" style={{ margin: 0 }}>Blocked by</p>
      {blockedBy.length > 0 ? (
        <table className="tbl" aria-label="Tasks this task waits for">
          <tbody>
            {blockedBy.map((b) => (
              <tr key={b.id}>
                <td><b>{b.title}</b><span className="sub">{b.line}</span></td>
                {canChange ? (
                  <td style={{ width: 1 }}>
                    <button type="button" className="btn sm quiet" disabled={pending} aria-label={`Stop waiting for ${b.title}`} onClick={() => act(() => removeBlockedBy(taskId, b.id))}>
                      Remove
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="small" style={{ marginTop: 14 }}>Nothing blocks this task.</p>
      )}
      <ActError error={error} />
      {canChange && choices.length > 0 ? (
        <form
          className={s.inline}
          aria-label="Add a task this one waits for"
          onSubmit={(e) => {
            e.preventDefault()
            if (pick) act(() => addBlockedBy(taskId, pick), () => setPick(''))
          }}
        >
          <div className={`field ${s.grow}`}>
            <label htmlFor="td-blocker">Waits for</label>
            <select id="td-blocker" required value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="" disabled>Choose a task on this project</option>
              {choices.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </div>
          <button type="submit" className="btn sm quiet" disabled={pending}>Add</button>
        </form>
      ) : null}
    </div>
  )
}

export type CommentLine = { id: string; author: string; body: string; edited: boolean; mine: boolean; when: ReactNode; avatar: ReactNode }

/** Comments, oldest first. The author may edit or remove their own, and an Admin or a Manager remove anyone's
 * (`canRemoveAny`); anyone on the Project may add one. */
export function Comments({ taskId, comments, canComment, canRemoveAny }: { taskId: string; comments: CommentLine[]; canComment: boolean; canRemoveAny: boolean }) {
  const { pending, error, act } = useAct()
  const [body, setBody] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  return (
    <>
      {comments.length > 0 ? (
        <ol className={s.plain} aria-label="Comments on this task">
          {comments.map((c) => (
            <li key={c.id} className="note">
              <div className="row" style={{ gap: 10 }}>
                {c.avatar}
                <b style={{ fontSize: 14 }}>{c.author}</b>
                <span className="code">{c.when}</span>
                {c.edited ? <span className="small">edited</span> : null}
                {((canComment && c.mine) || canRemoveAny) && editing !== c.id ? (
                  <span className={`row ${s.end}`} style={{ gap: 8 }}>
                    {canComment && c.mine ? (
                      <button type="button" className="btn sm quiet" disabled={pending} onClick={() => { setEditing(c.id); setDraft(c.body) }}>Edit</button>
                    ) : null}
                    <button type="button" className="btn sm quiet" disabled={pending} aria-label={`Remove the comment by ${c.author}`} onClick={() => act(() => archiveComment(c.id))}>
                      Remove
                    </button>
                  </span>
                ) : null}
              </div>
              {editing === c.id ? (
                <form
                  aria-label="Edit your comment"
                  onSubmit={(e) => {
                    e.preventDefault()
                    act(() => editComment(c.id, draft), () => setEditing(null))
                  }}
                >
                  <div className="field" style={{ marginTop: 10 }}>
                    <label htmlFor={`td-edit-${c.id}`}>Your comment</label>
                    <textarea id={`td-edit-${c.id}`} required maxLength={5000} value={draft} onChange={(e) => setDraft(e.target.value)} />
                  </div>
                  <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10, gap: 8 }}>
                    <button type="button" className="btn sm quiet" onClick={() => setEditing(null)}>Cancel</button>
                    <button type="submit" className="btn solid sm" disabled={pending}>Save</button>
                  </div>
                </form>
              ) : (
                <p style={{ whiteSpace: 'pre-wrap' }}>{c.body}</p>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="small" style={{ marginTop: 10 }}>No comments yet.</p>
      )}
      <ActError error={error} />
      {canComment && editing === null ? (
        <form
          aria-label="Add a comment"
          onSubmit={(e) => {
            e.preventDefault()
            act(() => addComment(taskId, body), () => setBody(''))
          }}
        >
          <div className="field" style={{ marginTop: 18 }}>
            <label htmlFor="td-comment">Your comment</label>
            <textarea id="td-comment" required maxLength={5000} placeholder="Write to the team on this task" value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button type="submit" className="btn solid sm" disabled={pending}>Comment</button>
          </div>
        </form>
      ) : null}
    </>
  )
}

export type LinkLine = { id: string; label: string; url: string; host: string; kind: string; by: string; canArchive: boolean }

/** Working-file links: the file stays in its own tool; this keeps where it lives. */
export function Links({ projectId, taskId, links, canAdd }: { projectId: string; taskId: string; links: LinkLine[]; canAdd: boolean }) {
  const { pending, error, act } = useAct()
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState('')
  const [kind, setKind] = useState<'working' | 'reference'>('working')
  return (
    <>
      {links.length > 0 ? (
        <table className="tbl" aria-label="Links on this task">
          <tbody>
            {links.map((l) => (
              <tr key={l.id}>
                <td>
                  <a href={l.url} target="_blank" rel="noopener noreferrer"><b>{l.label}</b></a>
                  <span className="sub">{l.kind} · {l.host} · added by {l.by}</span>
                </td>
                {l.canArchive ? (
                  <td style={{ width: 1 }}>
                    <button type="button" className="btn sm quiet" disabled={pending} aria-label={`Archive the link ${l.label}`} onClick={() => act(() => archiveLink(l.id))}>
                      Archive
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="small" style={{ marginTop: 10 }}>No links yet.</p>
      )}
      <ActError error={error} />
      {canAdd ? (
        <form
          className={s.inline}
          aria-label="Add a link"
          onSubmit={(e) => {
            e.preventDefault()
            act(() => addLink({ projectId, taskId, label, url, kind }), () => { setLabel(''); setUrl('') })
          }}
        >
          <div className={`field ${s.grow}`}>
            <label htmlFor="td-link-label">Link name</label>
            <input id="td-link-label" required maxLength={120} value={label} placeholder="Logo in Figma" onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className={`field ${s.grow}`}>
            <label htmlFor="td-link-url">Web address</label>
            <input id="td-link-url" type="url" required maxLength={2000} value={url} placeholder="https://" onChange={(e) => setUrl(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="td-link-kind">Kind</label>
            <select id="td-link-kind" value={kind} onChange={(e) => setKind(e.target.value === 'reference' ? 'reference' : 'working')}>
              <option value="working">Working file</option>
              <option value="reference">Reference</option>
            </select>
          </div>
          <button type="submit" className="btn sm" disabled={pending}>Add link</button>
        </form>
      ) : null}
    </>
  )
}

/** "Archive task" (and "Restore task" for an archived one). Archiving closes the panel. */
export function ArchiveTask({ taskId, archived, closeHref }: { taskId: string; archived: boolean; closeHref: string }) {
  const router = useRouter()
  const { pending, error, act } = useAct()
  return (
    <div>
      {archived ? (
        <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => restoreTask(taskId))}>Restore task</button>
      ) : (
        <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => archiveTask(taskId), () => router.push(closeHref))}>
          Archive task
        </button>
      )}
      <ActError error={error} />
    </div>
  )
}
