// The task panel ('?t=<id>'), from taskDetail: every field, then subtasks (each opens its own panel; a subtask's panel
// links back to its task), the checklist, what blocks it and what it blocks, comments, Working-file links and the
// task's own History. Each control is drawn only where the viewer may use it (taskDetail's `can`; links by the same
// can() rule their operation asks). On a task In review, whoever may move it chooses its reviewer.
import Link from 'next/link'
import { can } from '@/lib/access'
import { CATEGORIES_LABEL, DEPARTMENTS_LABEL, LINK_KINDS_LABEL, TASK_STATES_LABEL } from '@/lib/domain'
import { dayOf, fmtShort } from '@/lib/format'
import type { LinkRow } from '@/lib/links'
import type { RelatedTask, TaskDetail, TaskFormOptions } from '@/lib/tasks'
import type { User } from '@/lib/types'
import { ActivityLine, ActivityWhen } from '@/components/ui/ActivityLine'
import { Avatar } from '@/components/ui/Avatar'
import { PriorityChip, TaskStateChip } from '@/components/ui/Chips'
import { ArchiveTask, AssigneeControl, BlockedBy, Checklist, Comments, EditTask, Links, ReviewerControl, StateControl, Subtasks } from './PanelParts'
import { tasksHref, type TaskQuery } from './query'
import { lateWords } from './words'
import s from './tasks.module.css'

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** 'Nikhil Verma · due 8 Dec · To do' */
const relatedLine = (t: RelatedTask) =>
  [t.assignee_name ?? 'No assignee', t.due_on ? `due ${fmtShort(t.due_on)}` : null, TASK_STATES_LABEL[t.state]].filter(Boolean).join(' · ')

export function TaskPanel({
  detail,
  options,
  links,
  viewer,
  on,
  q,
}: {
  detail: TaskDetail
  options: TaskFormOptions | null
  links: LinkRow[]
  viewer: User
  on: string
  q: TaskQuery
}) {
  const closeHref = tasksHref(q, { t: '' })
  const { task: t, can: may } = detail
  const archived = !!t.archived_at
  const live = !archived
  const late = t.state === 'done' ? null : lateWords(t.due_on, on)
  const category = CATEGORIES_LABEL[t.category]
  // Who reviews a task In review is chosen by whoever may move it (Active Admins and Managers to choose from).
  const mayReviewer = t.state === 'in_review' && may.state && live
  const reviewers = [...(options?.reviewers ?? [])]
  if (t.reviewer_id && t.reviewer_name && !reviewers.some((r) => r.id === t.reviewer_id)) reviewers.unshift({ id: t.reviewer_id, name: t.reviewer_name })
  // Adding a link asks the same as commenting: being on the Project for a Member, anyone for Admin and Manager.
  const mayLink = live && may.comment
  const blockers = new Set(detail.blockedBy.map((b) => b.id))
  const blockChoices = (options?.tasks ?? []).filter((x) => x.id !== t.id && !blockers.has(x.id)).map((x) => ({ id: x.id, title: x.title }))
  const deliverables = (options?.deliverables ?? []).filter((d) => d.workstream_id === t.workstream_id).map((d) => ({ id: d.id, name: d.name }))
  if (t.deliverable_id && t.deliverable_name && !deliverables.some((d) => d.id === t.deliverable_id)) {
    deliverables.unshift({ id: t.deliverable_id, name: t.deliverable_name })
  }
  const stages = (options?.stages ?? []).filter((x) => x.workstream_id === t.workstream_id).map((x) => ({ id: x.id, name: x.name }))
  // "Repeats every cycle" is a Retainer's, set by an Admin or a Manager (those who may assign).
  const retainer = options?.workstreams.find((w) => w.id === t.workstream_id)?.kind === 'retainer'
  const subsDone = detail.subtasks.filter((x) => x.state === 'done').length
  const created = dayOf(t.created_at)

  return (
    <section className={`panel ${s.opened}`} id="task-detail" aria-labelledby="td-title" style={{ marginTop: 36 }}>
      <div className="panel-head" style={{ alignItems: 'flex-end' }}>
        <div>
          <p className="eyebrow">
            {archived ? 'Archived task' : 'Open task'} · <span className="code">{t.project_code}</span> · {category}
          </p>
          <h2 className="h2" id="td-title" style={{ marginTop: 8 }}>{t.title}</h2>
          <div className="row" style={{ marginTop: 12, gap: '10px 14px' }}>
            <PriorityChip priority={t.priority} />
            {may.state && live ? null : <TaskStateChip state={t.state} />}
            {t.blocked ? <span className="chip">Blocked</span> : null}
            {late ? <span className="late" style={{ fontSize: 14, fontWeight: 600 }}>{late}</span> : null}
          </div>
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          {may.state && live ? <StateControl taskId={t.id} state={t.state} /> : null}
          {may.edit && live ? (
            <EditTask
              taskId={t.id}
              deliverables={deliverables}
              stages={stages}
              canRepeat={retainer && may.assign && !t.parent_id}
              values={{
                title: t.title,
                description: t.description ?? '',
                priority: t.priority,
                deliverableId: t.deliverable_id ?? '',
                stageId: t.stage_id ?? '',
                recurring: t.recurring === 1,
                startOn: t.start_on ?? '',
                dueOn: t.due_on ?? '',
                estimate: t.estimate_hours === null || t.estimate_hours === undefined ? '' : String(Number(t.estimate_hours)),
              }}
            />
          ) : null}
          <Link className="btn sm quiet" href={closeHref}>Close</Link>
        </div>
      </div>
      <p className="small" style={{ marginTop: 10 }}>The assignee changes the state. A Manager or an Admin can too.</p>
      {archived ? <p className="small" style={{ marginTop: 6 }}>This task is archived. Restore it to change it.</p> : null}

      <dl className="facts">
        <div>
          <dt>Project</dt>
          <dd><Link href={`/projects/${t.project_code}`}>{t.project_name}</Link> · <span className="code">{t.project_code}</span></dd>
        </div>
        <div>
          <dt>Workstream</dt>
          <dd>
            <Link href={`/projects/${t.project_code}#ws-${t.category}`}>{category}</Link>
            {t.stage_name ? ` · Stage ${t.stage_name}` : ''}
          </dd>
        </div>
        {t.department ? (
          <div>
            <dt>Department</dt>
            <dd>{DEPARTMENTS_LABEL[t.department]}</dd>
          </div>
        ) : null}
        {t.parent_id ? (
          <div>
            <dt>Subtask of</dt>
            <dd><Link href={tasksHref(q, { t: t.parent_id }, '#task-detail')}>{t.parent_title}</Link></dd>
          </div>
        ) : null}
        <div>
          <dt>Deliverable</dt>
          <dd>{t.deliverable_name ?? 'None'}</dd>
        </div>
        <div>
          <dt>{may.assign && live ? <label htmlFor="td-assignee">Assignee</label> : 'Assignee'}</dt>
          <dd style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {may.assign && live ? (
              <AssigneeControl taskId={t.id} assigneeId={t.assignee_id} people={(options?.people ?? []).map((p) => ({ id: p.id, name: p.name }))} />
            ) : t.assignee_name ? (
              <>
                <Avatar name={t.assignee_name} beside small />
                {t.assignee_name}
              </>
            ) : (
              'Nobody yet'
            )}
          </dd>
        </div>
        {mayReviewer ? (
          <div>
            <dt><label htmlFor="td-reviewer">Reviewer</label></dt>
            <dd><ReviewerControl taskId={t.id} reviewerId={t.reviewer_id} reviewers={reviewers} /></dd>
          </div>
        ) : t.reviewer_name ? (
          <div>
            <dt>Reviewer</dt>
            <dd>{t.reviewer_name}</dd>
          </div>
        ) : null}
        <div>
          <dt>Created</dt>
          <dd>{created ? fmtShort(created) : ''}{t.created_by_name ? ` by ${t.created_by_name}` : ''}</dd>
        </div>
        {t.start_on ? (
          <div>
            <dt>Start</dt>
            <dd>{fmtShort(t.start_on)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Due</dt>
          <dd>{t.due_on ? late ? <span className="late">{fmtShort(t.due_on)} · {late}</span> : fmtShort(t.due_on) : 'No due date'}</dd>
        </div>
        {t.state === 'done' && t.done_at ? (
          <div>
            <dt>Done</dt>
            <dd>{fmtShort(dayOf(t.done_at))}</dd>
          </div>
        ) : null}
        <div>
          <dt>Estimated effort</dt>
          <dd>
            {t.estimate_hours === null || t.estimate_hours === undefined ? 'Not given' : `${Number(t.estimate_hours)} ${Number(t.estimate_hours) === 1 ? 'hour' : 'hours'}`}
            <span className="small" style={{ display: 'block', marginTop: 2 }}>Optional. There is no time tracking.</span>
          </dd>
        </div>
      </dl>
      {t.description ? <p style={{ marginTop: 22, maxWidth: '70ch', whiteSpace: 'pre-wrap' }}>{t.description}</p> : null}

      <div className="cols">
        <div className="main-col">
          {t.parent_id ? null : (
            <section aria-labelledby="td-subs">
              <div className="panel-head">
                <h3 className="h3" id="td-subs">Subtasks</h3>
                <span className="small">{detail.subtasks.length > 0 ? `${subsDone} of ${detail.subtasks.length} done · ` : ''}one level only</span>
              </div>
              {detail.subtasks.length > 0 ? (
                <span className="meter" aria-hidden="true"><span style={{ width: `${Math.round((subsDone / detail.subtasks.length) * 100)}%` }} /></span>
              ) : null}
              <Subtasks
                parentId={t.id}
                workstreamId={t.workstream_id}
                canAdd={may.subtask && live}
                subtasks={detail.subtasks.map((x) => ({
                  id: x.id, title: x.title, state: x.state, assignee: x.assignee_name, canState: x.can_state && live,
                  href: tasksHref(q, { t: x.id }, '#task-detail'),
                }))}
              />
            </section>
          )}

          <section aria-labelledby="td-check" style={{ marginTop: 36 }}>
            <div className="panel-head">
              <h3 className="h3" id="td-check">Checklist</h3>
              {detail.checklist.length > 0 ? (
                <span className="small">{detail.checklist.filter((i) => i.done === 1).length} of {detail.checklist.length} ticked</span>
              ) : null}
            </div>
            <Checklist taskId={t.id} canChange={may.checklist} items={detail.checklist.map((i) => ({ id: i.id, text: i.text, done: i.done === 1 }))} />
          </section>

          <section aria-labelledby="td-links" style={{ marginTop: 36 }}>
            <div className="panel-head">
              <h3 className="h3" id="td-links">Blocking</h3>
              <span className="small">Blocking does not move any dates. Change them by hand if needed.</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '20px 32px', marginTop: 14 }}>
              <div>
                <p className="lbl" style={{ margin: 0 }}>Blocks</p>
                {detail.blocks.length > 0 ? (
                  <table className="tbl" aria-label="Tasks this task blocks">
                    <tbody>
                      {detail.blocks.map((b) => (
                        <tr key={b.id}><td><b>{b.title}</b><span className="sub">{relatedLine(b)}</span></td></tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="small" style={{ marginTop: 14 }}>No task waits for this one.</p>
                )}
              </div>
              <BlockedBy
                taskId={t.id}
                canChange={may.edit && live}
                choices={blockChoices}
                blockedBy={detail.blockedBy.map((b) => ({ id: b.id, title: b.title, line: relatedLine(b) }))}
              />
            </div>
          </section>

          <section aria-labelledby="td-comments" style={{ marginTop: 36 }}>
            <div className="panel-head">
              <h3 className="h3" id="td-comments">Comments</h3>
              <span className="small">Only Sthyra Digital&apos;s people see these</span>
            </div>
            <Comments
              taskId={t.id}
              canComment={may.comment && live}
              canRemoveAny={may.assign && live}
              comments={detail.comments.map((c) => ({
                id: c.id,
                author: c.author_name,
                body: c.body,
                edited: !!c.edited_at,
                mine: c.author_id === viewer.id,
                when: <ActivityWhen at={c.created_at} on={on} />,
                avatar: <Avatar name={c.author_name} beside small />,
              }))}
            />
          </section>

          <section aria-labelledby="td-files" style={{ marginTop: 36 }}>
            <div className="panel-head">
              <h3 className="h3" id="td-files">Working files</h3>
              <span className="small">Links only. The file stays in the tool it was made in.</span>
            </div>
            <Links
              projectId={t.project_id}
              taskId={t.id}
              canAdd={mayLink}
              links={links.map((l) => ({
                id: l.id,
                label: l.label,
                url: l.url,
                host: hostOf(l.url),
                kind: LINK_KINDS_LABEL[l.kind],
                by: l.added_by_name ?? 'someone',
                canArchive: can(viewer, 'link.archive', { addedByMe: l.added_by === viewer.id }),
              }))}
            />
          </section>

          <section aria-labelledby="td-history" style={{ marginTop: 36 }}>
            <div className="panel-head">
              <h3 className="h3" id="td-history">History</h3>
              <span className="small">Assignments, dates and state moves, newest first</span>
            </div>
            {detail.history.length > 0 ? (
              <table className="tbl" aria-label="History of this task">
                <tbody>
                  {detail.history.map((row) => (
                    <tr key={row.id}>
                      <td className="code" style={{ whiteSpace: 'nowrap' }}><ActivityWhen at={row.at} on={on} /></td>
                      <td><ActivityLine row={row} where={false} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="small" style={{ marginTop: 10 }}>Nothing recorded yet.</p>
            )}
          </section>

          {may.edit ? (
            <div style={{ marginTop: 36 }}>
              <ArchiveTask taskId={t.id} archived={archived} closeHref={closeHref} />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}
