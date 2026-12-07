// The last row of tiles: Milestones in the next 14 days (with the line for next month's Cycles when it falls inside
// them) and Recent activity. Server components. Activity rows are drawn by the shared ActivityLine, never worded here.
//   <Milestones rows={d.milestones} nextCycle={d.nextCycle} on={on} />
//   <RecentActivity rows={d.activity} />
import Link from 'next/link'
import type { DashMilestone, Dashboard } from '@/lib/dashboard'
import type { ActivityRow } from '@/lib/activity'
import { CATEGORIES_LABEL } from '@/lib/domain'
import { daysBetween, fmtShort } from '@/lib/format'
import { CYCLE_LEAD_DAYS } from '@/lib/retainers'
import { ActivityLine, ActivityWhen } from '@/components/ui/ActivityLine'
import { Empty } from '@/components/ui/Empty'
import { days, monthOnly } from './words'

const DAY_CELL = { whiteSpace: 'nowrap' } as const

function MilestoneRow({ m, on }: { m: DashMilestone; on: string }) {
  return (
    <tr>
      <td className="num" style={DAY_CELL}>{m.delayed ? <span className="late">{fmtShort(m.due_on)}</span> : fmtShort(m.due_on)}</td>
      <td>
        <Link href={`/projects/${m.project_code}#ws-${m.category}`}><b>{m.name}</b></Link>
        <span className="sub">
          {m.client_name} · {CATEGORIES_LABEL[m.category]}
          {m.delayed ? <> · <span className="late">{days(daysBetween(m.due_on, on))} late</span></> : null}
        </span>
      </td>
    </tr>
  )
}

function CycleRow({ next }: { next: NonNullable<Dashboard['nextCycle']> }) {
  return (
    <tr>
      <td className="num" style={DAY_CELL}>{fmtShort(next.made_on)}</td>
      <td>
        <b>{monthOnly(next.month)} cycle starts for retainers</b>
        <span className="sub">
          Tasks for {next.retainers} {next.retainers === 1 ? 'retainer' : 'retainers'} are created, {days(CYCLE_LEAD_DAYS)} before the month
        </span>
      </td>
    </tr>
  )
}

export function Milestones({ rows, nextCycle, on }: { rows: DashMilestone[]; nextCycle: Dashboard['nextCycle']; on: string }) {
  // The Cycle line sits among the Milestones by its day.
  const before = nextCycle ? rows.filter((m) => m.due_on <= nextCycle.made_on) : rows
  const after = nextCycle ? rows.filter((m) => m.due_on > nextCycle.made_on) : []
  return (
    <section className="panel" aria-labelledby="miles">
      <div className="panel-head"><h2 className="h2" id="miles">Milestones, next 14 days</h2><Link className="small" href="/calendar">Calendar</Link></div>
      {rows.length === 0 && !nextCycle ? (
        <Empty>No Milestones in the next 14 days.</Empty>
      ) : (
        <table className="tbl" aria-label="Upcoming milestones">
          <tbody>
            {before.map((m) => <MilestoneRow key={m.id} m={m} on={on} />)}
            {nextCycle ? <CycleRow next={nextCycle} /> : null}
            {after.map((m) => <MilestoneRow key={m.id} m={m} on={on} />)}
          </tbody>
        </table>
      )}
    </section>
  )
}

export function RecentActivity({ rows }: { rows: ActivityRow[] }) {
  return (
    <section className="panel" aria-labelledby="recent">
      <div className="panel-head"><h2 className="h2" id="recent">Recent activity</h2><span className="small">Everyone</span></div>
      {rows.length === 0 ? (
        <Empty>Nothing has happened yet.</Empty>
      ) : (
        <table className="tbl" aria-label="Recent activity">
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="code" style={DAY_CELL}><ActivityWhen at={r.at} /></td>
                <td><ActivityLine row={r} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
