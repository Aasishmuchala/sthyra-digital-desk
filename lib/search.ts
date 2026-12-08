// Search over Clients, Projects and tasks, limited to what the viewer may see. A task counts when it is top-level or
// has an assignee; an unassigned subtask shows only inside its parent. Tasks come open ones of Active and Paused
// Projects first, then the latest due date first and undated last, so a title that repeats every month finds this one.
//   const { clients, projects, tasks } = await search(viewer, 'kaveri')
import { all } from '@/lib/db'
import { can, projectScope } from '@/lib/access'
import type { User } from '@/lib/types'

export type Hit = { id: string; title: string; sub: string; href: string }
export type SearchResult = { clients: Hit[]; projects: Hit[]; tasks: Hit[] }

const LIMIT = 20
const COUNTED = '(t.parent_id IS NULL OR t.assignee_id IS NOT NULL)'

/** `%q%` with `%`, `_` and `\` taken literally. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`

export async function search(viewer: User, q: string): Promise<SearchResult> {
  const empty: SearchResult = { clients: [], projects: [], tasks: [] }
  const text = (q ?? '').trim()
  if (text.length < 2 || !can(viewer, 'search.use')) return empty
  const pattern = like(text)
  const scope = projectScope(viewer)

  const clients = can(viewer, 'client.view')
    ? (
        await all<{ id: string; name: string; legal_name: string | null; city: string | null }>(
          `SELECT c.id, c.name, c.legal_name, c.city FROM clients c
            WHERE c.archived_at IS NULL AND (c.name ILIKE ? OR c.legal_name ILIKE ?)
            ORDER BY LOWER(c.name), c.id LIMIT ${LIMIT}`,
          pattern,
          pattern,
        )
      ).map((c) => ({ id: c.id, title: c.name, sub: [c.legal_name, c.city].filter(Boolean).join(' · ') || 'Client', href: `/clients/${c.id}` }))
    : []

  const projects = (
    await all<{ id: string; code: string; name: string; client_name: string }>(
      `SELECT p.id, p.code, p.name, c.name AS client_name FROM projects p JOIN clients c ON c.id = p.client_id
        WHERE ${scope.sql} AND p.archived_at IS NULL AND (p.name ILIKE ? OR p.code ILIKE ? OR c.name ILIKE ?)
        ORDER BY p.code DESC LIMIT ${LIMIT}`,
      ...scope.params,
      pattern,
      pattern,
      pattern,
    )
  ).map((p) => ({ id: p.id, title: p.name, sub: `${p.code} · ${p.client_name}`, href: `/projects/${p.code}` }))

  const tasks = (
    await all<{ id: string; title: string; code: string; project_name: string }>(
      `SELECT t.id, t.title, p.code, p.name AS project_name
         FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
        WHERE ${scope.sql} AND p.archived_at IS NULL AND w.archived_at IS NULL AND t.archived_at IS NULL
          AND ${COUNTED} AND t.title ILIKE ?
        ORDER BY (t.state <> 'done' AND p.status IN ('active', 'paused')) DESC, t.due_on IS NULL, t.due_on DESC, LOWER(t.title), t.id
        LIMIT ${LIMIT}`,
      ...scope.params,
      pattern,
    )
  ).map((t) => ({ id: t.id, title: t.title, sub: `${t.code} · ${t.project_name}`, href: `/tasks?t=${t.id}` }))

  return { clients, projects, tasks }
}
