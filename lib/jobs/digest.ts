// The 8:00 am email: for each person, the tasks due today and the ones overdue. Nobody with neither gets anything.
// One run per person per day (digest_runs), so a second call the same day sends nothing. Never throws.
import { all, newId, now, run, tx } from '@/lib/db'
import { fmtDate, fmtDay, today } from '@/lib/format'
import { kick } from '@/lib/notify'
import { queueEmail } from '@/lib/notify/mail'

const MAX_LINES = 15
const HREF = '/tasks?who=me'

type Person = { id: string; name: string; email: string; level: string }
type Row = { title: string; project_name: string; due_on: string }

const list = (head: string, lines: string[], total: number) => {
  const shown = lines.slice(0, MAX_LINES)
  if (total > shown.length) shown.push(`and ${total - shown.length} more`)
  return [head, ...shown].join('\n')
}

async function digestFor(p: Person, on: string): Promise<boolean> {
  // Only tasks the person may see, as listTasks: unarchived Workstreams, and for a Member the Projects they are on.
  const rows = await all<Row>(
    `SELECT t.title, pr.name AS project_name, t.due_on
       FROM tasks t JOIN projects pr ON pr.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
      WHERE t.assignee_id = ? AND t.archived_at IS NULL AND t.state <> 'done' AND w.archived_at IS NULL
        AND pr.archived_at IS NULL AND pr.status = 'active' AND t.due_on IS NOT NULL AND t.due_on <= ?
        AND (? <> 'member' OR pr.id IN (SELECT project_id FROM project_members WHERE user_id = ?))
      ORDER BY t.due_on, t.title, t.id`,
    p.id, on, p.level, p.id,
  )
  const due = rows.filter((r) => r.due_on === on)
  const late = rows.filter((r) => r.due_on < on)
  if (!due.length && !late.length) return false

  const title = `Your tasks for ${fmtDay(on)}: ${due.length} due today, ${late.length} overdue`
  const paragraphs: string[] = []
  if (due.length) paragraphs.push(list('Due today:', due.map((r) => `${r.title} · ${r.project_name}`), due.length))
  if (late.length) paragraphs.push(list('Overdue:', late.map((r) => `${r.title} · ${r.project_name} · was due ${fmtDate(r.due_on)}`), late.length))

  // One transaction: the claim, the email and the notice stand or fall together, so a failure leaves the day unclaimed
  // and the next run tries this person again.
  return tx(async () => {
    // Claim the day first: no row inserted means it was already sent.
    const claimed = await run('INSERT INTO digest_runs (day, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING', on, p.id)
    if (claimed.changes === 0) return false
    await queueEmail({ toEmail: p.email, toName: p.name, kind: 'digest', subject: title, paragraphs, href: HREF, linkLabel: 'Open my tasks' })
    await run(
      'INSERT INTO notices (id, user_id, at, kind, title, body, href, read_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
      newId(), p.id, now(), 'digest', title, paragraphs.join('\n\n').slice(0, 2000), HREF,
    )
    return true
  })
}

/** Queues the morning email and notice for each active person with a task due on `on` or overdue. Answers how many. */
export async function sendMorningDigest(on: string = today()): Promise<{ sent: number }> {
  let sent = 0
  try {
    const people = await all<Person>(
      "SELECT id, name, email, level FROM users WHERE active = 1 AND digest = 1 AND level IN ('admin', 'manager', 'member') ORDER BY id",
    )
    for (const p of people) {
      try {
        if (await digestFor(p, on)) sent++
      } catch {
        // One person failing must not stop the rest.
      }
    }
    if (sent) await kick()
  } catch {
    // Never throws: the morning route reports counts only.
  }
  return { sent }
}
