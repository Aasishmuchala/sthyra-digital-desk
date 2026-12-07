import Link from 'next/link'
import { requireUser } from '@/lib/guard'
import { search, type Hit } from '@/lib/search'
import { DeskBar } from '@/components/shell/Bars'
import { PageHead } from '@/components/ui/PageHead'

type Search = { q?: string | string[] }

function Group({ title, hits }: { title: string; hits: Hit[] }) {
  if (hits.length === 0) return null
  return (
    <section className="panel" style={{ marginTop: 20 }}>
      <div className="panel-head">
        <h2 className="h2">{title}</h2>
        <span className="small">{hits.length}</span>
      </div>
      <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0, display: 'grid', gap: 14 }}>
        {hits.map((h) => (
          <li key={h.id} style={{ display: 'grid', gap: 2, minWidth: 0, overflowWrap: 'anywhere' }}>
            <Link href={h.href}>{h.title}</Link>
            <span className="small">{h.sub}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser()
  const sp = await searchParams
  const raw = Array.isArray(sp.q) ? sp.q[0] : sp.q
  const q = typeof raw === 'string' ? raw.slice(0, 100) : ''
  const text = q.trim()
  const found = await search(user, text)
  const none = found.clients.length + found.projects.length + found.tasks.length === 0
  const staff = user.level === 'admin' || user.level === 'manager'

  return (
    <>
      <DeskBar user={user} current="search" q={q} />
      <main className="wrap">
        <PageHead eyebrow="Sthyra Digital · Search" title="Search" lead={staff ? 'Clients, projects and tasks.' : 'Projects and tasks.'} />
        <form method="get" action="/search" className="fields" style={{ marginTop: 28, alignItems: 'end' }}>
          <div className="field">
            <label htmlFor="search-q">Search for</label>
            <input id="search-q" name="q" type="search" defaultValue={q} maxLength={100} />
          </div>
          <div className="row" style={{ gap: 10 }}>
            <button className="btn solid" type="submit">Search</button>
          </div>
        </form>

        {text.length < 2 ? (
          <p className="small" style={{ marginTop: 24 }}>Type at least two letters.</p>
        ) : none ? (
          <p className="small" style={{ marginTop: 24 }}>Nothing found for &quot;{text}&quot;.</p>
        ) : (
          <>
            <Group title="Clients" hits={found.clients} />
            <Group title="Projects" hits={found.projects} />
            <Group title="Tasks" hits={found.tasks} />
          </>
        )}
      </main>
    </>
  )
}
