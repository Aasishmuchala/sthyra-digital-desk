import { requireUser } from '@/lib/guard'
import { can } from '@/lib/access'
import { listTasks, taskDetail, taskFormOptions, type TaskFilter, type TaskRow } from '@/lib/tasks'
import { listLinks } from '@/lib/links'
import { listProjects } from '@/lib/projects'
import { directory } from '@/lib/team'
import { CATEGORIES_LABEL } from '@/lib/domain'
import { addDays, dayOf, fmtDate, fmtDay, fmtShort, today, two } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { Empty } from '@/components/ui/Empty'
import { Board } from '@/components/tasks/Board'
import { Filters } from '@/components/tasks/Filters'
import { NewTask } from '@/components/tasks/NewTask'
import { TaskList } from '@/components/tasks/TaskList'
import { TaskPanel } from '@/components/tasks/TaskPanel'
import { asCategory, asDue, asPriority, asState, readQuery, tasksHref, type Due, type TaskQuery } from '@/components/tasks/query'
import type { Card } from '@/components/tasks/types'
import s from '@/components/tasks/tasks.module.css'
import { dueWords, weekdayOf } from '@/components/tasks/words'

// Tasks (design/project/Tasks.dc.html). Every filter is in the address (components/tasks/query.ts) and goes to
// listTasks with the viewer, who sees only what they may. A Member opens on "My tasks". The board shows the open
// tasks due within the next 7 days (overdue included) unless a "Due" filter is chosen, and the tasks Done in the
// last 7 days; the list shows what the filters give, or with '?archived=1' only the archived tasks (where a task's
// panel offers "Restore task"). '?t=<id>' opens a task's panel, '?new=1' the "New task" dialog. On a phone an opened
// task comes first, under the page head.
export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser()
  const on = today()
  const q = readQuery(await searchParams)

  // Who: 'me', everyone ('all'), or one person; a Member with no choice in the address sees their own.
  const whoRaw = q.who ?? (user.level === 'member' ? 'me' : 'all')
  const who = whoRaw === 'all' ? undefined : whoRaw
  const view: 'board' | 'list' = q.view === 'list' ? 'list' : 'board'
  const due: Due = asDue(q.due) ?? (view === 'board' ? 'soon' : 'all')
  const state = asState(q.state)
  const archived = view === 'list' && q.archived === '1'
  const base: TaskFilter = {
    who,
    projectCode: q.project,
    category: asCategory(q.category),
    priority: asPriority(q.priority),
    q: q.q,
  }
  const dueFilter = due === 'all' ? undefined : due

  const [counted, open, done, projects, people] = await Promise.all([
    // The tiles count the open tasks these filters give, whatever their due date.
    listTasks(user, base, on),
    archived
      ? listTasks(user, { ...base, state, due: dueFilter, archived: true, includeDone: true }, on)
      : state === 'done' ? Promise.resolve([] as TaskRow[]) : listTasks(user, { ...base, state, due: dueFilter }, on),
    // The board's Done lane: Done in the last 7 days. The list shows Done tasks only when asked for.
    archived
      ? Promise.resolve([] as TaskRow[])
      : view === 'board' && (!state || state === 'done')
        ? listTasks(user, { ...base, due: q.due ? dueFilter : undefined, state: 'done', doneSince: addDays(on, -6) }, on)
        : state === 'done'
          ? listTasks(user, { ...base, due: dueFilter, state: 'done' }, on)
          : Promise.resolve([] as TaskRow[]),
    listProjects(user, {}, on),
    directory(user),
  ])

  const shown = [...open, ...done]
  const cards: Card[] = shown.map((t) => {
    const d = dueWords(t.due_on, on)
    const doneDay = dayOf(t.done_at)
    return {
      id: t.id,
      title: t.title,
      state: t.state,
      priority: t.priority,
      projectCode: t.project_code,
      category: CATEGORIES_LABEL[t.category],
      parentTitle: t.parent_title,
      assignee: t.assignee_name,
      reviewer: t.reviewer_name,
      dueText: d.text,
      late: t.state !== 'done' && d.late,
      doneText: doneDay ? `Done ${fmtDay(doneDay)}` : 'Done',
      blockedBy: t.blocked_by_count,
      subtasksDone: t.subtasks_done,
      subtasksTotal: t.subtasks_total,
      canState: t.can.state,
      href: tasksHref(q, { t: t.id, new: '' }, '#task-detail'),
    }
  })

  // The panel and the "New task" dialog.
  const detail = q.t ? await taskDetail(user, q.t) : null
  const [panelOptions, panelLinks] = detail
    ? await Promise.all([taskFormOptions(user, detail.task.project_code, on), listLinks(user, { taskId: detail.task.id })])
    : [null, []]
  const newOpen = q.new === '1'
  const newOptions = newOpen && q.project ? await taskFormOptions(user, q.project, on) : null

  // Projects to filter by, or to add a task to: the live ones (Active and Paused), and the one in the address.
  const live = projects.filter((p) => !p.archived_at && (p.status === 'active' || p.status === 'paused' || p.code === q.project))
  const projectChoices = live.map((p) => ({ code: p.code, name: p.name })).sort((a, b) => a.code.localeCompare(b.code))
  const openForNew = projectChoices.filter((p) => live.some((x) => x.code === p.code && (x.status === 'active' || x.status === 'paused')))

  const dueBy = `Due by ${fmtShort(addDays(on, 7))}`
  const dueSaid: Record<Due, string> = {
    overdue: 'everything overdue',
    today: 'everything due today',
    week: 'everything due this week',
    soon: `everything due by ${fmtShort(addDays(on, 7))}`,
    all: 'every open task',
  }
  const plural = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`
  const afterNew = (() => {
    const href = tasksHref(q, { new: '', t: '' })
    return href.includes('?') ? `${href}&` : `${href}?`
  })()
  const panelQuery: TaskQuery = { ...q, new: '' }

  return (
    <>
      <DeskBar user={user} current="tasks" />
      <main className="wrap">
        <div className="split">
          <div>
            <p className="eyebrow">Sthyra Digital · {weekdayOf(on)} {fmtDate(on)}</p>
            <h1 className="h1">Tasks</h1>
            <p className="lead">Every task assigned across the team, laid out by state, so late and waiting work is easy to see.</p>
          </div>
          <div className="row">
            <NewTask q={q} open={newOpen} projects={openForNew} options={newOptions} viewerId={user.id} after={afterNew} canRepeat={can(user, 'task.assign')} />
          </div>
        </div>

        <div className={s.body}>
          <div className="counts">
            <div className="count"><b>{two(counted.length)}</b><span>Open tasks</span></div>
            {(() => {
              const overdue = counted.filter((t) => t.due_on !== null && t.due_on < on).length
              return <div className={overdue > 0 ? 'count risk' : 'count'}><b>{two(overdue)}</b><span>Overdue</span></div>
            })()}
            <div className="count"><b>{two(counted.filter((t) => t.due_on === on).length)}</b><span>Due today</span></div>
            <div className="count"><b>{two(counted.filter((t) => t.state === 'in_review').length)}</b><span>In review</span></div>
          </div>

          <Filters
            q={q}
            mine={who === 'me'}
            personValue={who === 'me' ? user.id : (who ?? 'all')}
            due={due}
            dueByLabel={dueBy}
            view={view}
            archived={archived}
            projects={projectChoices}
            people={people.map((p) => ({ id: p.id, name: p.name }))}
          />
          <p className="small" style={{ marginTop: 14, maxWidth: '90ch' }}>
            Members see only tasks on their own projects. Assigning a task sends that person an email and an in-app notice. Each morning everyone gets a digest of what is due and overdue.
          </p>

          <section aria-labelledby="board-h" style={{ marginTop: 32 }}>
            <div className="split" style={{ alignItems: 'baseline', paddingBottom: 4 }}>
              {archived ? (
                <h2 className="h3" id="board-h">Archived tasks</h2>
              ) : (
                <h2 className="sr" id="board-h">{view === 'board' ? 'Board' : 'List'}</h2>
              )}
              {shown.length > 0 ? (
                <p className="small">
                  {archived
                    ? `Showing ${shown.length} archived ${shown.length === 1 ? 'task' : 'tasks'}. Open one to restore it.`
                    : view === 'board'
                      ? `Showing ${plural(shown.length)}: ${dueSaid[due]}, and what was done in the last 7 days. Drag a card, or use its state control, to change its state.`
                      : `Showing ${plural(shown.length)}: ${dueSaid[due]}.`}
                </p>
              ) : null}
            </div>
            {shown.length === 0 ? (
              <Empty>{archived ? 'No archived tasks.' : 'No tasks match these filters.'}</Empty>
            ) : view === 'board' ? (
              <Board cards={cards} openId={detail?.task.id ?? null} />
            ) : (
              <TaskList cards={cards} />
            )}
          </section>

          {detail ? (
            <TaskPanel detail={detail} options={panelOptions} links={panelLinks} viewer={user} on={on} q={panelQuery} />
          ) : q.t ? (
            <p className="small" style={{ marginTop: 36 }}>That task was not found.</p>
          ) : null}
        </div>
      </main>
    </>
  )
}
