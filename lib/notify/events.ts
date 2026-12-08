// One small function per moment worth telling someone about. Each takes ids, looks up what it needs,
// and never throws: call it after the write has succeeded, as one awaited line.
import { all, get } from '@/lib/db'
import { CATEGORIES_LABEL, type Category } from '@/lib/domain'
import { fmtDate } from '@/lib/format'
import { kick, notify } from './index'
import { STUDIO, queueEmail } from './mail'

const nameOf = async (userId: string | null | undefined) =>
  userId ? (await get<{ name: string }>('SELECT name FROM users WHERE id = ?', userId))?.name ?? null : null

const admins = async () => (await all<{ id: string }>("SELECT id FROM users WHERE level = 'admin' AND active = 1")).map((r) => r.id)

/**
 * Of `userIds`, those who may see Project `projectId` now: active, and an Admin or a Manager, or a Member on it. An
 * event about a Project tells nobody else.
 */
async function seeing(projectId: string, userIds: (string | null | undefined)[]): Promise<string[]> {
  const ids = userIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
  if (ids.length === 0) return []
  const rows = await all<{ id: string }>(
    `SELECT u.id FROM users u
      WHERE u.id = ANY(string_to_array(?, ',')) AND u.active = 1
        AND (u.level IN ('admin', 'manager')
             OR (u.level = 'member' AND EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = ? AND m.user_id = u.id)))`,
    ids.join(','),
    projectId,
  )
  const may = new Set(rows.map((r) => r.id))
  return ids.filter((x) => may.has(x))
}

const quiet = async (work: () => Promise<void>) => {
  try {
    await work()
  } catch {
    // A notice is never worth breaking the action that caused it.
  }
}

type TaskBits = {
  id: string
  project_id: string
  title: string
  assignee_id: string | null
  reviewer_id: string | null
  created_by: string | null
  due_on: string | null
  code: string
  project_name: string
}

function task(taskId: string): Promise<TaskBits | undefined> {
  return get<TaskBits>(
    `SELECT t.id, t.project_id, t.title, t.assignee_id, t.reviewer_id, t.created_by, t.due_on, p.code, p.name AS project_name
       FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = ?`,
    taskId,
  )
}

/**
 * A login was made for a team member: emails them an invitation with a link, valid 7 days, to choose their own
 * password. No password is ever sent. `link` is the one createInvite() already made for the page, so the email and
 * the page carry the same link (a second one would end the first).
 */
export async function loginCreated(userId: string, link: string): Promise<void> {
  await quiet(async () => {
    const u = await get<{ id: string; name: string; email: string; active: number; last_sign_in_at: string | null }>(
      'SELECT id, name, email, active, last_sign_in_at FROM users WHERE id = ?',
      userId,
    )
    if (!u || !u.active) return
    // Someone who has signed in before is being sent a new link by an Admin ("Send a new set-password link"), which
    // has already stopped their old password: they are not told they have a new login.
    const returning = !!u.last_sign_in_at
    const id = await queueEmail({
      toEmail: u.email,
      toName: u.name,
      kind: 'invite',
      subject: returning ? `A new link to choose your password for the ${STUDIO} desk` : `Your login to the ${STUDIO} desk`,
      paragraphs: returning
        ? [
            `An Admin has sent you a new link to choose your password for the ${STUDIO} desk. Your old password no longer works.`,
            `You sign in with this address, ${u.email}. The link below works once, for 7 days.`,
          ]
        : [
            `You now have a login to the ${STUDIO} desk, where you will find your projects and tasks.`,
            `You sign in with this address, ${u.email}. Choose your password with the link below; it works once, for 7 days.`,
          ],
      href: link,
      linkLabel: 'Choose your password',
    })
    if (id) await kick()
  })
}

/** A task was given to someone. Not sent when they gave it to themselves. */
export async function taskAssigned(taskId: string, byId?: string | null): Promise<void> {
  await quiet(async () => {
    const t = await task(taskId)
    if (!t || !t.assignee_id || t.assignee_id === byId) return
    const by = await nameOf(byId)
    await notify(await seeing(t.project_id, [t.assignee_id]), {
      kind: 'task-assigned',
      title: `New task: ${t.title}`,
      body: `${by ? `${by} gave you` : 'You have'} a task on ${t.project_name}${t.due_on ? `, due ${fmtDate(t.due_on)}` : ''}.`,
      href: `/tasks?t=${t.id}`,
      email: true,
    })
  })
}

/** Someone was put on a Project. */
export async function addedToProject(projectId: string, userId: string, byId?: string | null): Promise<void> {
  await quiet(async () => {
    if (userId === byId) return
    const p = await get<{ code: string; name: string }>('SELECT code, name FROM projects WHERE id = ?', projectId)
    if (!p) return
    const by = await nameOf(byId)
    await notify([userId], {
      kind: 'project-added',
      title: `You are on ${p.name}`,
      body: `${by ?? 'Someone'} added you to ${p.code}.`,
      href: `/projects/${p.code}`,
    })
  })
}

/** A comment on a task: tells its assignee and its creator, not the person who wrote it. */
export async function taskCommented(taskId: string, byId: string): Promise<void> {
  await quiet(async () => {
    const t = await task(taskId)
    if (!t) return
    const to = await seeing(t.project_id, [t.assignee_id, t.created_by].filter((x) => x !== byId))
    const by = (await nameOf(byId)) ?? 'Someone'
    await notify(to, {
      kind: 'task-comment',
      title: `New comment: ${t.title}`,
      body: `${by} commented on "${t.title}" on ${t.project_name}.`,
      href: `/tasks?t=${t.id}`,
    })
  })
}

/** A task was moved to In review: tells its reviewer, not when they moved it themselves. */
export async function taskForReview(taskId: string, byId: string): Promise<void> {
  await quiet(async () => {
    const t = await task(taskId)
    if (!t || !t.reviewer_id || t.reviewer_id === byId) return
    const by = (await nameOf(byId)) ?? 'Someone'
    await notify(await seeing(t.project_id, [t.reviewer_id]), {
      kind: 'task-review',
      title: `Ready for review: ${t.title}`,
      body: `${by} moved "${t.title}" on ${t.project_name} to In review.`,
      href: `/tasks?t=${t.id}`,
    })
  })
}

/** A Deliverable is ready for internal review: tells the Project's owner, or every Admin when it has none who may be told. */
export async function deliverableForReview(deliverableId: string, byId: string): Promise<void> {
  await quiet(async () => {
    const d = await get<{ id: string; name: string; project_id: string; code: string; project_name: string; owner_id: string | null }>(
      `SELECT d.id, d.name, p.id AS project_id, p.code, p.name AS project_name, p.owner_id
         FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id WHERE d.id = ?`,
      deliverableId,
    )
    if (!d) return
    const [owner] = await seeing(d.project_id, [d.owner_id])
    const to = (owner ? [owner] : await admins()).filter((x) => x !== byId)
    const by = (await nameOf(byId)) ?? 'Someone'
    await notify(to, {
      kind: 'deliverable-review',
      title: `Ready for internal review: ${d.name}`,
      body: `${by} marked "${d.name}" on ${d.project_name} ready for internal review.`,
      href: `/projects/${d.code}?d=${d.id}`,
    })
  })
}

/** A Workstream was marked Blocked: tells the Project's owner and every Admin, not the person who did it. */
export async function workstreamBlocked(workstreamId: string, byId: string): Promise<void> {
  await quiet(async () => {
    const w = await get<{ category: string; blocked_reason: string | null; project_id: string; code: string; project_name: string; owner_id: string | null }>(
      `SELECT w.category, w.blocked_reason, p.id AS project_id, p.code, p.name AS project_name, p.owner_id
         FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE w.id = ?`,
      workstreamId,
    )
    if (!w) return
    const to = (await seeing(w.project_id, [w.owner_id, ...(await admins())])).filter((x) => x !== byId)
    await notify(to, {
      kind: 'workstream-blocked',
      title: `Blocked: ${CATEGORIES_LABEL[w.category as Category] ?? w.category} on ${w.project_name}`,
      body: w.blocked_reason ?? '',
      href: `/projects/${w.code}`,
    })
  })
}
