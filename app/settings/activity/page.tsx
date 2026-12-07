import Link from 'next/link'
import { requireUser } from '@/lib/guard'
import { all, get } from '@/lib/db'
import { fmtTime } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { AUDIT_KINDS, AUDIT_KINDS_LABEL, LEVELS_LABEL, type Level } from '@/lib/domain'

const PAGE = 100

type Row = {
  id: string
  at: string
  user_id: string | null
  user_name: string | null
  level: string | null
  old_value: string | null
  new_value: string | null
  what: string
  detail: string | null
  ip: string | null
  code: string | null
  project_name: string | null
}

type Search = { person?: string | string[]; kind?: string | string[]; project?: string | string[]; before?: string | string[] }

const one = (v: string | string[] | undefined, max = 64): string => {
  const s = Array.isArray(v) ? v[0] : v
  return typeof s === 'string' && s.length <= max ? s : ''
}

const LEVEL = (l: string | null): string => (l ? (LEVELS_LABEL[l as Level] ?? l) : '')

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser('admin')
  const sp = await searchParams
  const person = one(sp.person)
  const project = one(sp.project)
  const kindRaw = one(sp.kind)
  const kind = (AUDIT_KINDS as readonly string[]).includes(kindRaw) ? kindRaw : ''
  // "Older" carries the last row shown as "<at>~<id>", so paging is exact even when two things share a moment.
  const [beforeAt, beforeId] = one(sp.before, 120).split('~')
  const cursor = beforeAt && beforeId && !Number.isNaN(Date.parse(beforeAt)) ? { at: beforeAt, id: beforeId } : null

  const where: string[] = []
  const params: string[] = []
  if (person) {
    where.push('a.user_id = ?')
    params.push(person)
  }
  if (project) {
    where.push('a.project_id = ?')
    params.push(project)
  }
  if (kind) {
    where.push('a.kind = ?')
    params.push(kind)
  }
  if (cursor) {
    where.push('(a.at < ? OR (a.at = ? AND a.id < ?))')
    params.push(cursor.at, cursor.at, cursor.id)
  }
  const rows = await all<Row>(
    `SELECT a.id, a.at, a.user_id, a.user_name, a.level, a.what, a.detail, a.old_value, a.new_value, a.ip, p.code, p.name AS project_name
       FROM activity a LEFT JOIN projects p ON p.id = a.project_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY a.at DESC, a.id DESC LIMIT ${PAGE + 1}`,
    ...params,
  )
  const more = rows.length > PAGE
  const shown = rows.slice(0, PAGE)
  const last = shown[shown.length - 1]

  const people = await all<{ id: string; name: string; level: string }>('SELECT id, name, level FROM users ORDER BY name')
  const projects = await all<{ id: string; code: string; name: string }>('SELECT id, code, name FROM projects ORDER BY code DESC')
  const total = (await get<{ n: number }>('SELECT count(*) AS n FROM activity'))?.n ?? 0

  const link = (extra: Record<string, string>) => {
    const q = new URLSearchParams()
    if (person) q.set('person', person)
    if (project) q.set('project', project)
    if (kind) q.set('kind', kind)
    for (const [k, v] of Object.entries(extra)) q.set(k, v)
    const s = q.toString()
    return s ? `/settings/activity?${s}` : '/settings/activity'
  }

  return (
    <>
      <DeskBar user={user} current="settings" />
      <main className="wrap">
        <p className="eyebrow">
          <Link href="/settings">Settings</Link> · Activity
        </p>
        <h1 className="h1">Who did what</h1>
        <p className="lead">Sign-ins and changes to people, Stages, Statuses, Deliverable states, assignments, Dates and Values, newest first.</p>

        <form method="get" action="/settings/activity" className="fields" style={{ marginTop: 28, alignItems: 'end' }}>
          <div className="field">
            <label htmlFor="person">Person</label>
            <select id="person" name="person" defaultValue={person}>
              <option value="">Everyone</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {LEVEL(p.level)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="project">Project</label>
            <select id="project" name="project" defaultValue={project}>
              <option value="">Every project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="kind">Kind</label>
            <select id="kind" name="kind" defaultValue={kind}>
              <option value="">Every kind</option>
              {AUDIT_KINDS.map((k) => (
                <option key={k} value={k}>{AUDIT_KINDS_LABEL[k]}</option>
              ))}
            </select>
          </div>
          <div className="row" style={{ gap: 10 }}>
            <button className="btn solid" type="submit">Show</button>
            {(person || project || kind) && <Link className="btn quiet" href="/settings/activity">Show everything</Link>}
          </div>
        </form>

        <section className="panel" style={{ marginTop: 32 }} aria-labelledby="list">
          <div className="panel-head">
            <h2 className="h2" id="list">{cursor ? 'Older activity' : 'Latest activity'}</h2>
            <span className="small">{total === 1 ? 'One thing recorded' : `${total} things recorded`} in all</span>
          </div>
          <div className="scroll">
            <table className="tbl" style={{ minWidth: 900 }}>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Who</th>
                  <th scope="col">What</th>
                  <th scope="col">Project</th>
                  <th scope="col">From</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      {person || project || kind || cursor
                        ? 'Nothing here. Choose another person, project or kind, or show everything.'
                        : 'Nothing recorded yet. Sign-ins, approvals and changes to people will show here as they happen.'}
                    </td>
                  </tr>
                )}
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtTime(r.at)}</td>
                    <td>
                      <b>{r.user_name ?? 'Nobody signed in'}</b>
                      {r.level && <span className="sub">{LEVEL(r.level)}</span>}
                    </td>
                    <td>
                      {r.what}
                      {r.detail && <span className="sub">{r.detail}</span>}
                      {(r.old_value || r.new_value) && <span className="sub">{r.old_value ?? 'none'} → {r.new_value ?? 'none'}</span>}
                    </td>
                    <td>
                      {r.code ? (
                        <>
                          {r.code}
                          <span className="sub">{r.project_name}</span>
                        </>
                      ) : (
                        ''
                      )}
                    </td>
                    <td className="code">{r.ip ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(cursor || more) && (
            <div className="row" style={{ marginTop: 20, gap: 10 }}>
              {cursor && <Link className="btn quiet sm" href={link({})}>Newest</Link>}
              {more && last && (
                <Link className="btn sm" href={link({ before: `${last.at}~${last.id}` })}>Older</Link>
              )}
            </div>
          )}
        </section>
      </main>
    </>
  )
}
