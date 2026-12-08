import Link from 'next/link'
import { Fragment, type ReactNode } from 'react'
import { requireUser } from '@/lib/guard'
import { dashboardFor } from '@/lib/dashboard'
import { expectedValues, type Value } from '@/lib/money'
import { fmtDate, today } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { Attention, Counts } from '@/components/dashboard/Attention'
import { InternalReview, OpenEnquiries, WithClient } from '@/components/dashboard/Waiting'
import { DueTasks, Workload } from '@/components/dashboard/Work'
import { Milestones, RecentActivity } from '@/components/dashboard/Timeline'
import { weekday } from '@/components/dashboard/words'
import s from '@/components/dashboard/dashboard.module.css'

// The Dashboard (design/project/Main.dc.html): one read, dashboardFor, for the viewer's Level. Admin and Manager also
// see the open Enquiries with their Expected values and Team workload; a Member sees neither, no value anywhere, and
// their own tasks under "My tasks". No actions here: every item links to its place.
export default async function DashboardPage() {
  const user = await requireUser()
  const on = today()
  const d = await dashboardFor(user, on)
  const staff = user.level === 'admin' || user.level === 'manager'
  const enquiries = staff ? d.enquiries : null
  const values: Map<string, Value> = enquiries ? await expectedValues(user, enquiries.open.map((e) => e.id)) : new Map()

  // Under two tiles, what the read also counts (lib/dashboard.ts): Active Projects whose Start date is after today,
  // Projects set Completed in the last 30 days, and (Admin and Manager) the Clients won in them: those whose first
  // Project was made in the last 30 days, each named while there are three or fewer.
  const projectsNote = <>{d.projects.upcoming} not started yet<br />{d.projects.completed} completed in 30 days</>
  const fresh = d.newClients ?? []
  const clientsNote = d.newClients ? (
    <>
      {fresh.length} {fresh.length === 1 ? 'client' : 'clients'} won in 30 days
      {fresh.length > 0 && fresh.length <= 3
        ? fresh.map((c, i) => <Fragment key={c.id}>{i === 0 ? <br /> : ', '}<Link href={`/clients/${c.id}`}>{c.name}</Link></Fragment>)
        : null}
    </>
  ) : null
  const tiles: [string, number, boolean, ReactNode?][] = [
    ['Active projects', d.projects.active, false, projectsNote],
    ['Delayed', d.attention.delayedWorkstreams + d.attention.delayedDeliverables, true],
    ['Blocked', d.attention.blockedWorkstreams, false],
    ['Deliverables with client', d.deliverables.withClient.length, false],
    ...(enquiries ? [['Open enquiries', enquiries.open.length, false, clientsNote] as [string, number, boolean, ReactNode]] : []),
    ['Tasks overdue', d.tasks.overdue.length, true],
  ]

  return (
    <>
      <DeskBar user={user} current="dashboard" />
      <main className="wrap">
        <div className="split">
          <div>
            <p className="eyebrow">Sthyra Digital · {weekday(on)} {fmtDate(on)}</p>
            <h1 className="h1">Dashboard</h1>
            <p className="lead">What needs a decision today: late work, work waiting on a client, and who is carrying what.</p>
          </div>
          <div className="row">
            <Link className="btn" href="/tasks?new=1">New task</Link>
            {staff ? <Link className="btn solid" href="/enquiries?new=1">New enquiry</Link> : null}
          </div>
        </div>

        <Counts tiles={tiles} />

        <Attention rows={d.attention.rows} />

        <div className="tiles">
          <WithClient rows={d.deliverables.withClient} on={on} />
          <InternalReview rows={d.deliverables.internalReview} on={on} />
          {enquiries ? <OpenEnquiries enquiries={enquiries} values={values} /> : null}
        </div>

        <div className={`tiles ${s.wide}`}>
          {staff ? (
            <DueTasks title="Due today and overdue" tasks={[...d.tasks.overdue, ...d.tasks.dueToday]} on={on} empty="Nothing is due today or overdue." />
          ) : (
            <DueTasks title="My tasks" tasks={[...d.tasks.overdue, ...d.tasks.dueToday, ...d.tasks.upcoming]} on={on} empty="Nothing of yours is due in the next 7 days." who={false} />
          )}
          {staff && d.workload ? <Workload rows={d.workload} /> : null}
        </div>

        <div className={`tiles ${s.wide}`}>
          <Milestones rows={d.milestones} nextCycle={d.nextCycle} on={on} />
          <RecentActivity rows={d.activity} />
        </div>
      </main>
    </>
  )
}
