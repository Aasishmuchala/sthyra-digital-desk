// One person's panel, under the People table when their row is opened (`/team?p=<id>`): their email and phone, and
// their open tasks, each a link to its panel on the Tasks screen. No hooks: the page draws it on the server.
import Link from 'next/link'
import { CATEGORIES_LABEL } from '@/lib/domain'
import { daysBetween, fmtDay, fmtShort } from '@/lib/format'
import type { TaskRow } from '@/lib/tasks'
import { PriorityChip, TaskStateChip } from '@/components/ui/Chips'
import { Empty } from '@/components/ui/Empty'

function Due({ on, due }: { on: string; due: string | null }) {
  if (!due) return <span className="small">No date</span>
  if (due < on) {
    const late = daysBetween(due, on)
    return <span className="late">{fmtShort(due)} · {late} {late === 1 ? 'day' : 'days'} late</span>
  }
  if (due === on) return <>Today</>
  return <>{fmtDay(due)}</>
}

export function OpenTasks({ name, email, phone, whoParam, tasks, on }: {
  name: string
  email: string
  phone: string | null
  whoParam: string
  tasks: TaskRow[]
  on: string
}) {
  return (
    <section className="panel" id="tasks" style={{ marginTop: 20 }} aria-labelledby="open-tasks">
      <div className="panel-head">
        <div>
          <h2 className="h2" id="open-tasks">Open tasks · {name}</h2>
          <p className="small" style={{ marginTop: 6 }}>
            <a href={`mailto:${email}`}>{email}</a>
            {phone ? <> · <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a></> : null}
          </p>
        </div>
        <span className="row" style={{ gap: 10 }}>
          <Link className="btn sm" href={`/tasks?who=${whoParam}`}>Open in Tasks</Link>
          <Link className="btn sm quiet" href="/team">Close</Link>
        </span>
      </div>
      {tasks.length === 0 ? (
        <Empty>No open tasks.</Empty>
      ) : (
        <div className="scroll">
          <table className="tbl" style={{ minWidth: 760 }} aria-label={`Open tasks of ${name}`}>
            <thead>
              <tr><th scope="col">Task</th><th scope="col">Project</th><th scope="col">Due</th><th scope="col">State</th><th scope="col">Priority</th></tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/tasks?t=${t.id}`}>{t.title}</Link>
                    {t.parent_title ? <span className="sub">Subtask of {t.parent_title}</span> : null}
                  </td>
                  <td>
                    <Link className="code" href={`/projects/${t.project_code}`}>{t.project_code}</Link>
                    <span className="sub">{t.project_name} · {CATEGORIES_LABEL[t.category]}</span>
                  </td>
                  <td><Due on={on} due={t.due_on} /></td>
                  <td><TaskStateChip state={t.state} /></td>
                  <td><PriorityChip priority={t.priority} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
