import Link from 'next/link'
import { requireUser } from '@/lib/guard'
import { listProjects, type ProjectRow } from '@/lib/projects'
import { agreedValues, type Value } from '@/lib/money'
import { PROJECT_STATUSES, PROJECT_STATUSES_LABEL, type ProjectStatus } from '@/lib/domain'
import { today } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { FilterTabs } from '@/components/ui/FilterTabs'
import { Empty } from '@/components/ui/Empty'
import { ProjectTable, inListOrder } from '@/components/project/ProjectTable'

// The Projects list (design/project/Projects.dc.html), from listProjects with the viewer. Filters live in the address:
// ?status=<active|paused|completed|cancelled>, ?manager=<owner_id> (Admin and Manager), ?archived=1 (the archived
// Projects only). A Member sees only the Projects they are on, no values, and each Client as plain text.
type Search = { status?: string; manager?: string; archived?: string }

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser()
  const sp = await searchParams
  const on = today()
  const staff = user.level === 'admin' || user.level === 'manager'
  const archived = sp.archived === '1'
  const status = (PROJECT_STATUSES as readonly string[]).includes(sp.status ?? '') ? (sp.status as ProjectStatus) : null
  const manager = staff && sp.manager ? sp.manager : null

  // "Show archived" asks for them alongside the live ones, and keeps only the archived.
  const base = (await listProjects(user, { archived }, on)).filter((p) => (archived ? p.archived_at !== null : p.archived_at === null))
  const managers = [...new Map(base.filter((p) => p.owner_id && p.owner_name).map((p) => [p.owner_id!, p.owner_name!])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
  const mine = manager ? base.filter((p) => p.owner_id === manager) : base
  const rows = inListOrder(status ? mine.filter((p) => p.status === status) : mine)
  const values: Map<string, Value> = staff ? await agreedValues(user, rows.map((p) => p.id)) : new Map()

  const count = (s: ProjectStatus) => mine.filter((p) => p.status === s).length
  const late = (p: ProjectRow) => p.delayed || p.workstreams.some((w) => w.late !== null)
  const tiles: [string, number, boolean][] = [
    ...PROJECT_STATUSES.map((s): [string, number, boolean] => [PROJECT_STATUSES_LABEL[s], count(s), false]),
    ['Delayed', mine.filter(late).length, true],
    ['Blocked', mine.filter((p) => p.blocked > 0).length, false],
  ]
  const href = (next: { status?: ProjectStatus | null; archived?: boolean }) => {
    const q = new URLSearchParams()
    const s = next.status === undefined ? status : next.status
    if (s) q.set('status', s)
    if (manager) q.set('manager', manager)
    if (next.archived ?? archived) q.set('archived', '1')
    const t = q.toString()
    return t ? `/projects?${t}` : '/projects'
  }
  const heading = `${archived ? 'Archived' : status ? PROJECT_STATUSES_LABEL[status] : 'All'} projects`

  return (
    <>
      <DeskBar user={user} current="projects" />
      <main className="wrap">
        <div className="split">
          <div>
            <p className="eyebrow">Sthyra Digital · {base.length} {base.length === 1 ? 'project' : 'projects'}</p>
            <h1 className="h1">Projects</h1>
            <p className="lead">Every agreed engagement. Project status is set by hand; Stage belongs to each Workstream inside it.</p>
          </div>
          {staff ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10 }}>
              <p className="small">A project starts when an enquiry is Won.</p>
              <Link className="btn" href="/enquiries">Go to Enquiries</Link>
            </div>
          ) : null}
        </div>

        <div className="counts">
          {tiles.map(([label, n, risk]) => (
            <div key={label} className={risk && n > 0 ? 'count risk' : 'count'}><b>{String(n).padStart(2, '0')}</b><span>{label}</span></div>
          ))}
        </div>

        <div className="row" style={{ marginTop: 32, alignItems: 'flex-end', gap: '16px 24px' }}>
          <FilterTabs
            label="Project status"
            tabs={[
              { label: 'All', href: href({ status: null }), count: mine.length, current: !status },
              ...PROJECT_STATUSES.map((s) => ({ label: PROJECT_STATUSES_LABEL[s], href: href({ status: s }), count: count(s), current: status === s })),
            ]}
          />
          {staff ? (
            <form method="get" action="/projects" className="row" style={{ alignItems: 'flex-end', gap: 8 }}>
              {status ? <input type="hidden" name="status" value={status} /> : null}
              {archived ? <input type="hidden" name="archived" value="1" /> : null}
              <div className="field" style={{ width: 190 }}>
                <label htmlFor="f-mgr">Manager</label>
                <select id="f-mgr" name="manager" defaultValue={manager ?? ''}>
                  <option value="">All managers</option>
                  {managers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </div>
              <button className="btn sm" type="submit">Show</button>
            </form>
          ) : null}
          <Link className="btn sm quiet" href={href({ archived: !archived })}>{archived ? 'Hide archived' : 'Show archived'}</Link>
        </div>

        <section className="panel" style={{ marginTop: 28 }} aria-labelledby="all">
          <div className="panel-head">
            <h2 className="h2" id="all">{heading}</h2>
            <p className="small">Active first, by code. One line per Workstream, with its current Stage.</p>
          </div>
          {rows.length > 0 ? <ProjectTable rows={rows} values={values} staff={staff} on={on} /> : <Empty>No projects here.</Empty>}
          <p className="small" style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
            Deliverables approved counts those the client has Approved or that were Delivered.{' '}
            {staff ? 'Members see only the projects they are on and never see values.' : 'You see only the projects you are on.'}
          </p>
        </section>
      </main>
    </>
  )
}
