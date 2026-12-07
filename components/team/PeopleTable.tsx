// The People table of the Team screen (design/project/Team.dc.html): one row per person who has signed in or been
// invited and accepted, with their Level, Departments, the Active Projects they are on or manage, and their workload.
// No hooks: the page draws it on the server. The row is the name with the job under it, as the mock-up draws it; the
// email and phone are in the person's panel (OpenTasks). A Member's table has no number columns: their own numbers
// sit under their name. The name links to `?p=<id>` only when the viewer may see that person's tasks.
import { Fragment } from 'react'
import Link from 'next/link'
import { DEPARTMENTS_LABEL, LEVELS_LABEL } from '@/lib/domain'
import type { Person, Workload } from '@/lib/team'
import { Avatar } from '@/components/ui/Avatar'
import { EditPerson } from './EditPerson'
import s from './team.module.css'

function Codes({ codes }: { codes: string[] }) {
  return (
    <>
      {codes.map((c, i) => (
        <Fragment key={c}>
          {i > 0 ? ' ' : ''}
          <span className={s.codeItem}>
            <Link className="code" href={`/projects/${c}`}>{c}</Link>
            {i < codes.length - 1 ? ' ·' : ''}
          </span>
        </Fragment>
      ))}
    </>
  )
}

/** "All projects" for an Admin; "Manages …" for a Manager, then any other Project they are on; else the Projects they are on. */
function Projects({ p }: { p: Person }) {
  if (p.level === 'admin') return <>All projects</>
  const others = p.projects.filter((c) => !p.manages.includes(c))
  if (!p.manages.length && !others.length) return <span className="small">None</span>
  if (!p.manages.length) return <><Codes codes={others} />{p.level === 'member' && others.length === 1 ? ' only' : ''}</>
  return (
    <>
      Manages <Codes codes={p.manages} />
      {others.length ? <span className="sub">Also on <Codes codes={others} /></span> : null}
    </>
  )
}

export function PeopleTable({
  people,
  loads,
  chosenId,
  mayOpen,
  admin,
  counts,
  totals,
}: {
  people: Person[]
  loads: Map<string, Workload>
  chosenId: string | null
  /** The people whose open tasks the viewer may list (`?p=`). */
  mayOpen: (id: string) => boolean
  /** The Admin gets "Edit" on every row. */
  admin: boolean
  /** The three number columns, for an Admin or a Manager. A Member's page leaves them out and shows their own
   *  numbers under their name. */
  counts: boolean
  /** The "Whole team" line, for an Admin or a Manager. */
  totals: { open: number; dueThisWeek: number; overdue: number } | null
}) {
  const scale = Math.max(0, ...[...loads.values()].map((w) => w.open)) + 1
  return (
    <div className="scroll">
      <table className="tbl" style={{ minWidth: !counts ? 760 : admin ? 1120 : 1040 }}>
        <thead>
          <tr>
            <th scope="col" style={{ width: 230 }}>Person</th>
            <th scope="col">Level</th>
            <th scope="col">Departments</th>
            <th scope="col">Projects</th>
            {counts ? (
              <>
                <th scope="col" style={{ width: 220 }}>Open tasks</th>
                <th scope="col">Due this week</th>
                <th scope="col">Overdue</th>
              </>
            ) : null}
            {admin ? <th scope="col"><span className="sr">Actions</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {people.map((p) => {
            const w = loads.get(p.id)
            const chosen = p.id === chosenId
            return (
              <tr key={p.id} className={chosen ? s.chosen : undefined}>
                <td>
                  <span className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                    <Avatar name={p.name} beside />
                    <span>
                      {mayOpen(p.id)
                        ? <Link href={`/team?p=${p.id}#tasks`} aria-current={chosen ? 'true' : undefined}><b>{p.name}</b></Link>
                        : <b>{p.name}</b>}
                      {p.job ? <span className="sub">{p.job}</span> : null}
                      {!counts && w ? (
                        <span className="sub" data-own="numbers">
                          {w.open} open · {w.dueThisWeek} due this week · {w.overdue > 0 ? <span className="late">{w.overdue} overdue</span> : '0 overdue'}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </td>
                <td>{LEVELS_LABEL[p.level]}</td>
                <td>{p.departments.length ? p.departments.map((d) => DEPARTMENTS_LABEL[d]).join(', ') : <span className="small">None</span>}</td>
                <td><Projects p={p} /></td>
                {counts ? (
                  <>
                    <td data-col="open">
                      {w ? (
                        <span className={s.load}>
                          <span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{ width: `${Math.round((w.open / scale) * 100)}%` }} /></span>
                          <span className={`num ${s.loadNum}`}>{w.open}</span>
                        </span>
                      ) : null}
                    </td>
                    <td className="num" data-col="week">{w ? (w.dueThisWeek > 0 ? w.dueThisWeek : <span className="small">0</span>) : null}</td>
                    <td className="num" data-col="overdue">{w ? (w.overdue > 0 ? <span className="late">{w.overdue}</span> : <span className="small">0</span>) : null}</td>
                  </>
                ) : null}
                {admin ? (
                  <td style={{ textAlign: 'right' }}>
                    <EditPerson person={{ id: p.id, name: p.name, job: p.job, phone: p.phone, level: p.level, departments: p.departments }} />
                  </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
        {totals ? (
          <tfoot>
            <tr className={s.foot}>
              <td colSpan={4}><b>Whole team</b></td>
              <td className="num" style={{ textAlign: 'right' }} data-col="open"><b>{totals.open}</b></td>
              <td className="num" data-col="week"><b>{totals.dueThisWeek}</b></td>
              <td className="num" data-col="overdue">{totals.overdue > 0 ? <b className="late">{totals.overdue}</b> : <b>0</b>}</td>
              {admin ? <td /> : null}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  )
}
