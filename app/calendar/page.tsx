import Link from 'next/link'
import { requireUser } from '@/lib/guard'
import { calendarMonth, type CalendarItem } from '@/lib/calendar'
import { listProjects } from '@/lib/projects'
import { today } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { PageHead } from '@/components/ui/PageHead'
import s from './calendar.module.css'

type Search = { m?: string | string[]; project?: string | string[] }

const one = (v: string | string[] | undefined, max = 64): string => {
  const x = Array.isArray(v) ? v[0] : v
  return typeof x === 'string' && x.length <= max ? x : ''
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
// A task is plain text; a Milestone and a Deliverable carry a chip naming what they are.
const KIND_WORD: Record<CalendarItem['kind'], string> = { task: 'Task', milestone: 'Milestone', deliverable: 'Deliverable' }

/** 'YYYY-MM' moved by `by` months. */
function shiftMonth(ym: string, by: number): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser()
  const sp = await searchParams
  const projects = await listProjects(user)
  const picked = one(sp.project)
  const project = projects.some((p) => p.code === picked) ? picked : ''
  const cal = await calendarMonth(user, one(sp.m, 7) || today().slice(0, 7), project ? { projectCode: project } : {})
  const now = today()

  const [y, m] = cal.month.split('-').map(Number)
  const title = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, 1)))
  const lead = (cal.days[0] ? new Date(`${cal.days[0].date}T00:00:00Z`).getUTCDay() + 6 : 0) % 7
  const link = (ym: string) => `/calendar?m=${ym}${project ? `&project=${encodeURIComponent(project)}` : ''}`
  const total = cal.days.reduce((n, d) => n + d.items.length, 0)

  return (
    <>
      <DeskBar user={user} current="calendar" />
      <main className="wrap">
        <PageHead eyebrow="Sthyra Digital · Calendar" title={title} lead="Task, Milestone and Deliverable dates. Open one to go to its place.">
          <Link className="btn sm" href={link(shiftMonth(cal.month, -1))}>Previous</Link>
          <Link className="btn sm" href={link(shiftMonth(cal.month, 1))}>Next</Link>
        </PageHead>

        <form method="get" action="/calendar" className="fields" style={{ marginTop: 28, alignItems: 'end' }}>
          <input type="hidden" name="m" value={cal.month} />
          <div className="field">
            <label htmlFor="cal-project">Project</label>
            <select id="cal-project" name="project" defaultValue={project}>
              <option value="">Every project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.code}>
                  {p.code} · {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="row" style={{ gap: 10 }}>
            <button className="btn" type="submit">Show</button>
            {project && <Link className="btn quiet" href={`/calendar?m=${cal.month}`}>Every project</Link>}
          </div>
        </form>

        {total === 0 && <p className="small" style={{ marginTop: 20 }}>Nothing is due this month.</p>}

        <div className={s.heads} aria-hidden="true">
          {WEEKDAYS.map((d) => (
            <span key={d} className={s.head}>{d}</span>
          ))}
        </div>
        <ol className={s.grid} aria-label={`Days of ${title}`}>
          {Array.from({ length: lead }, (_, i) => (
            <li key={`pad-${i}`} className={`${s.cell} ${s.pad}`} aria-hidden="true" />
          ))}
          {cal.days.map((d) => {
            const isToday = d.date === now
            return (
              <li key={d.date} className={`${s.cell}${d.items.length === 0 ? ` ${s.quiet}` : ''}`} aria-current={isToday ? 'date' : undefined}>
                <span className={s.num}>
                  <span className={s.name}>{WEEKDAYS[(new Date(`${d.date}T00:00:00Z`).getUTCDay() + 6) % 7]}</span>
                  {Number(d.date.slice(8))}
                  <span className={s.name}>{new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short' }).format(new Date(`${d.date}T00:00:00Z`))}</span>
                </span>
                {d.items.length > 0 && (
                  <ul className={s.items}>
                    {d.items.map((it) => (
                      <li key={`${it.kind}-${it.id}`} className={`${s.item}${it.delayed ? ' late' : ''}${it.done ? ` ${s.done}` : ''}`}>
                        {it.kind === 'task' ? null : <span className={`chip${it.done ? ' mute' : ''}`}>{KIND_WORD[it.kind]}</span>}
                        <Link href={it.href}>{it.title}</Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ol>
      </main>
    </>
  )
}
