// The second row of tiles: the tasks due (a Member's own, headed "My tasks") and Team workload (Admin and Manager).
// Server components; a task links to its panel, a person to their place on the Team screen.
//   <DueTasks title="Due today and overdue" tasks={[...d.tasks.overdue, ...d.tasks.dueToday]} on={on} />
//   <DueTasks title="My tasks" tasks={…} on={on} who={false} />   // a Member's own: no Who column
// Every workload row has a second line, so the rows keep one rhythm: the Departments, else the job, else a blank line.
//   <Workload rows={d.workload} />
import Link from 'next/link'
import type { DashTask, Dashboard } from '@/lib/dashboard'
import { CATEGORIES_LABEL, DEPARTMENTS_LABEL } from '@/lib/domain'
import { daysBetween, fmtDay } from '@/lib/format'
import { PriorityChip } from '@/components/ui/Chips'
import { Empty } from '@/components/ui/Empty'
import { Progress } from '@/components/ui/Progress'
import { days } from './words'

function Due({ due, on }: { due: string | null; on: string }) {
  if (!due) return null
  if (due < on) return <span className="late">{days(daysBetween(due, on))} late</span>
  if (due === on) return <>Today</>
  return <>{fmtDay(due)}</>
}

export function DueTasks({ title, tasks, on, empty, who = true }: { title: string; tasks: DashTask[]; on: string; empty: string; who?: boolean }) {
  return (
    <section className="panel" aria-labelledby="due">
      <div className="panel-head"><h2 className="h2" id="due">{title}</h2><Link className="small" href="/tasks">All tasks</Link></div>
      {tasks.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <div className="scroll">
          <table className="tbl" style={{ minWidth: who ? 560 : 440 }}>
            <thead><tr><th scope="col">Task</th>{who ? <th scope="col">Who</th> : null}<th scope="col">Due</th><th scope="col">Priority</th></tr></thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/tasks?t=${t.id}`}><b>{t.title}</b></Link>
                    <span className="sub"><span className="code">{t.project_code}</span> · {CATEGORIES_LABEL[t.category]}</span>
                  </td>
                  {who ? <td>{t.assignee_name ?? ''}</td> : null}
                  <td><Due due={t.due_on} on={on} /></td>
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

export function Workload({ rows }: { rows: NonNullable<Dashboard['workload']> }) {
  const busy = rows.filter((w) => w.open > 0)
  const most = Math.max(1, ...busy.map((w) => w.open))
  return (
    <section className="panel" aria-labelledby="load">
      <div className="panel-head"><h2 className="h2" id="load">Team workload</h2><Link className="small" href="/team">Team</Link></div>
      <p className="small" style={{ marginTop: 14 }}>Open tasks per person. Not hours.</p>
      {busy.length === 0 ? (
        <Empty>Nobody has an open task.</Empty>
      ) : (
        <div className="bars">
          {busy.map((w) => (
            <Row key={w.user_id} w={w} most={most} />
          ))}
        </div>
      )}
    </section>
  )
}

function Row({ w, most }: { w: NonNullable<Dashboard['workload']>[number]; most: number }) {
  return (
    <>
      <span>
        <Link href={`/team?p=${w.user_id}`}>{w.name}</Link>
        <span className="small" style={{ display: 'block' }}>
          {w.departments.length ? w.departments.map((d) => DEPARTMENTS_LABEL[d]).join(', ') : w.job || '\u00a0'}
        </span>
      </span>
      <Progress done={w.open} total={most} label={`${w.open} open tasks`} />
      <span className="num">
        {w.open} open{w.overdue > 0 ? <> · <span className="late">{w.overdue} late</span></> : null}
      </span>
    </>
  )
}
