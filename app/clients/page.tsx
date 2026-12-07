import Link from 'next/link'
import { requireUser } from '@/lib/guard'
import { listClients, type ClientRow } from '@/lib/clients'
import { listProjects, type ProjectRow } from '@/lib/projects'
import { listEnquiries, type EnquiryRow } from '@/lib/enquiries'
import { expectedValues } from '@/lib/money'
import { lastChangeByClient } from '@/lib/activity'
import { directory } from '@/lib/team'
import { CLIENT_STATUSES, type ClientStatus } from '@/lib/domain'
import { two } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { PageHead } from '@/components/ui/PageHead'
import { FilterTabs } from '@/components/ui/FilterTabs'
import { Empty } from '@/components/ui/Empty'
import { NewClient } from '@/components/clients/ClientForm'
import { ClientFilters } from '@/components/clients/ClientFilters'
import { ClientTable } from '@/components/clients/ClientTable'

// The Clients list (design/project/Clients.dc.html). The address holds the filters: ?status=active|prospect|past,
// ?manager=<userId>, ?q=<words> and ?archived=1 (the archived Clients, each with "Restore client").

type Search = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
const OPEN = new Set(['new', 'discovery', 'proposal_sent'])
const GROUP_ORDER: ClientStatus[] = ['active', 'prospect', 'past']
const HEADING: Record<ClientStatus | 'all', string> = { all: 'All clients', active: 'Active clients', prospect: 'Prospect clients', past: 'Past clients' }

function href(p: { status?: string; manager?: string; q?: string; archived?: boolean }): string {
  const sp = new URLSearchParams()
  if (p.status) sp.set('status', p.status)
  if (p.manager) sp.set('manager', p.manager)
  if (p.q) sp.set('q', p.q)
  if (p.archived) sp.set('archived', '1')
  const s = sp.toString()
  return s ? `/clients?${s}` : '/clients'
}

function groupBy<T>(list: T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const x of list) out.set(key(x), [...(out.get(key(x)) ?? []), x])
  return out
}

export default async function ClientsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser('admin', 'manager')
  const sp = await searchParams
  const archived = one(sp.archived) === '1'
  const q = one(sp.q).trim()
  const manager = one(sp.manager)
  const rawStatus = one(sp.status)
  const status = (CLIENT_STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as ClientStatus) : null

  const live = await listClients(user)
  const shelf = archived ? await listClients(user, { archived: true }) : live
  const found = q ? await listClients(user, { archived, q }) : shelf
  const byManager = manager ? found.filter((c) => c.manager_id === manager) : found
  const shown = status ? byManager.filter((c) => c.status === status) : byManager

  const managers = [...new Map(shelf.filter((c) => c.manager_id && c.manager_name).map((c) => [c.manager_id!, c.manager_name!])).entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name))

  const projects = groupBy<ProjectRow>(await listProjects(user), (p) => p.client_id)
  const open = (await listEnquiries(user)).filter((e) => OPEN.has(e.stage))
  const openByClient = groupBy<EnquiryRow>(open, (e) => e.client_id)
  const values = await expectedValues(user, open.map((e) => e.id))
  const last = await lastChangeByClient(user, shown.map((c) => c.id))

  const people = await directory(user)
  const pickers = people.filter((p) => p.level === 'admin' || p.level === 'manager').map((p) => ({ id: p.id, name: p.name }))

  const count = (list: ClientRow[], s: ClientStatus) => list.filter((c) => c.status === s).length
  const groups = GROUP_ORDER.filter((s) => !status || s === status)
    .map((s): [ClientStatus, ClientRow[]] => [s, shown.filter((c) => c.status === s)])
    .filter(([, rows]) => rows.length > 0)
  const keep = { manager, q, archived }

  return (
    <>
      <DeskBar user={user} current="clients" />
      <main className="wrap">
        <PageHead
          eyebrow={`Sthyra Digital · ${live.length} ${live.length === 1 ? 'client' : 'clients'}`}
          title="Clients"
          lead="Every organisation we work for or are courting. Client status is worked out from each Client's Projects, never typed."
        >
          <NewClient managers={pickers} />
        </PageHead>

        <div className="counts">
          <div className="count"><b>{two(count(live, 'active'))}</b><span>Active</span></div>
          <div className="count"><b>{two(count(live, 'prospect'))}</b><span>Prospect</span></div>
          <div className="count"><b>{two(count(live, 'past'))}</b><span>Past</span></div>
          <div className="count"><b>{two(open.length)}</b><span>Open enquiries</span></div>
        </div>

        <div className="split" style={{ marginTop: 28 }}>
          <FilterTabs
            label="Client status"
            tabs={[
              { label: 'All', href: href(keep), count: byManager.length, current: !status },
              { label: 'Active', href: href({ ...keep, status: 'active' }), count: count(byManager, 'active'), current: status === 'active' },
              { label: 'Prospect', href: href({ ...keep, status: 'prospect' }), count: count(byManager, 'prospect'), current: status === 'prospect' },
              { label: 'Past', href: href({ ...keep, status: 'past' }), count: count(byManager, 'past'), current: status === 'past' },
            ]}
          />
          <ClientFilters key={`${manager} ${q}`} managers={managers} manager={manager} q={q} status={status ?? ''} archived={archived} />
        </div>

        <section className="panel" style={{ marginTop: 24 }} aria-labelledby="list">
          <div className="panel-head">
            <h2 className="h2" id="list">{archived ? 'Archived clients' : HEADING[status ?? 'all']}</h2>
            <p className="small">{archived ? 'Restore one to bring it back to the list.' : 'Active first, then Prospect, then Past.'}</p>
          </div>
          {shown.length === 0 ? (
            <Empty>{archived ? 'No archived clients here.' : 'No clients here.'}</Empty>
          ) : (
            <ClientTable groups={groups} projects={projects} enquiries={openByClient} values={values} last={last} archived={archived} />
          )}
        </section>

        <p className="small" style={{ marginTop: 20 }}>
          {archived ? (
            <>These clients are archived and hidden from the list. <Link href={href({ manager, q, status: status ?? '' })}>Hide archived</Link>.</>
          ) : (
            <>Nothing is deleted, only archived. Archived clients are hidden from this list. <Link href={href({ ...keep, status: status ?? '', archived: true })}>Show archived</Link>. Members do not see values.</>
          )}
        </p>
      </main>
    </>
  )
}
