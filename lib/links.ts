// Working-file links: the Figma, Drive or Adobe address of the file itself (decision 13). The platform stores no
// Working file in Phase 1, only where it lives. A link hangs on a Project and, if wanted, a Workstream, a Deliverable
// or a task of that Project.
//   const made = await addLink(actor, { projectId, deliverableId, label: 'Logo in Figma', url: 'https://www.figma.com/file/abc' })
//   await archiveLink(actor, id)          Result; nothing is deleted
//   const links = await listLinks(viewer, { deliverableId })
// A hidden or missing Project or link answers "not found" before any permission answer.
import { z } from 'zod'
import { all, get, newId, now, run } from './db'
import { can, isOnProject, projectFor, projectScope } from './access'
import { audit } from './audit'
import { LINK_KINDS } from './domain'
import type { Link, Result, User } from './types'

const NOT_ALLOWED = 'You cannot do that.'
const NOT_FOUND = 'That was not found.'
const BAD_URL = 'Paste a full web address, starting with https://.'
const BAD_LABEL = 'Give the link a label of 1 to 120 characters.'

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const ok = <T>(data: T): { ok: true; data: T } => ({ ok: true, data })

const OptId = z.preprocess((v) => (v === '' ? null : v), z.string().min(1).nullable().optional())

const AddInput = z.object({
  projectId: z.string().min(1),
  workstreamId: OptId,
  deliverableId: OptId,
  taskId: OptId,
  kind: z.enum(LINK_KINDS).optional(),
  label: z.string().trim().min(1).max(120),
  url: z.string().trim().min(1).max(2000),
})
export type AddLinkInput = z.input<typeof AddInput>

/** The address, when it is a web address a browser may open; anything else (javascript:, ftp:, a bare word) is null. */
function webAddress(text: string): string | null {
  try {
    const u = new URL(text)
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname ? u.toString() : null
  } catch {
    return null
  }
}

/** Every target must belong to the Project, and a Deliverable named together with a Workstream must be that Workstream's. */
async function targetsOnProject(projectId: string, v: { workstreamId?: string | null; deliverableId?: string | null; taskId?: string | null }): Promise<boolean> {
  if (v.workstreamId && !(await get('SELECT 1 AS one FROM workstreams WHERE id = ? AND project_id = ?', v.workstreamId, projectId))) return false
  if (v.deliverableId) {
    const d = await get<{ workstream_id: string }>(
      'SELECT d.workstream_id FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id WHERE d.id = ? AND w.project_id = ?',
      v.deliverableId, projectId,
    )
    if (!d || (v.workstreamId && d.workstream_id !== v.workstreamId)) return false
  }
  if (v.taskId && !(await get('SELECT 1 AS one FROM tasks WHERE id = ? AND project_id = ?', v.taskId, projectId))) return false
  return true
}

/** Adds a link. A Member may on a Project they are on; Admin and Manager on any they can see. */
export async function addLink(actor: User, input: AddLinkInput): Promise<Result<{ id: string }>> {
  const projectId = typeof input?.projectId === 'string' ? input.projectId : ''
  const found = projectId ? await projectFor(projectId, actor) : null
  if (!found) return fail(NOT_FOUND)
  if (!can(actor, 'link.add', { onProject: await isOnProject(actor.id, projectId) })) return fail(NOT_ALLOWED)
  const parsed = AddInput.safeParse(input)
  if (!parsed.success) {
    const key = String(parsed.error.issues[0].path[0] ?? '')
    if (key === 'url') return fail(BAD_URL)
    if (key === 'label') return fail(BAD_LABEL)
    return fail('Check the link details.')
  }
  const v = parsed.data
  const url = webAddress(v.url)
  if (!url) return fail(BAD_URL)
  if (!(await targetsOnProject(projectId, v))) return fail(NOT_FOUND)
  const id = newId()
  await run(
    `INSERT INTO links (id, project_id, workstream_id, deliverable_id, task_id, kind, label, url, added_by, added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, projectId, v.workstreamId ?? null, v.deliverableId ?? null, v.taskId ?? null, v.kind ?? 'working', v.label, url, actor.id, now(),
  )
  await audit(actor, 'Added a link', v.label, projectId)
  return ok({ id })
}

/** Archives a link. A Member may archive only their own; Admin and Manager any they can see. */
export async function archiveLink(actor: User, id: string): Promise<Result> {
  if (typeof id !== 'string') return fail(NOT_FOUND)
  const link = await get<Link>('SELECT * FROM links WHERE id = ?', id)
  const found = link ? await projectFor(link.project_id, actor) : null
  if (!link || !found) return fail(NOT_FOUND)
  if (!can(actor, 'link.archive', { addedByMe: link.added_by === actor.id })) return fail(NOT_ALLOWED)
  if (link.archived_at) return ok(null)
  await run('UPDATE links SET archived_at = ? WHERE id = ?', now(), id)
  await audit(actor, 'Archived a link', link.label, link.project_id)
  return ok(null)
}

export type LinkRow = Link & { added_by_name: string | null }

/** The live links `viewer` may see, newest first, narrowed by Project, Deliverable or task. */
export async function listLinks(viewer: User, filters: { projectId?: string; deliverableId?: string; taskId?: string } = {}): Promise<LinkRow[]> {
  const scope = projectScope(viewer, 'p')
  const where = [scope.sql, 'l.archived_at IS NULL']
  const params: string[] = [...scope.params]
  if (filters.projectId) (where.push('l.project_id = ?'), params.push(filters.projectId))
  if (filters.deliverableId) (where.push('l.deliverable_id = ?'), params.push(filters.deliverableId))
  if (filters.taskId) (where.push('l.task_id = ?'), params.push(filters.taskId))
  return all<LinkRow>(
    `SELECT l.*, u.name AS added_by_name FROM links l JOIN projects p ON p.id = l.project_id LEFT JOIN users u ON u.id = l.added_by
      WHERE ${where.join(' AND ')} ORDER BY l.added_at DESC, l.id DESC`,
    ...params,
  )
}
