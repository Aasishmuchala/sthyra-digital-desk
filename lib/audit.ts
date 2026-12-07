// The activity record: who did what, when, from where. Admins read it at /settings/activity.
//   await audit(user, 'Signed in')
//   await record(user, { kind: 'stage', what: 'Moved the Stage', subject: { type: 'workstream', id }, from, to, projectId })
// audit() writes kind 'other' (cleared after 400 days); record() writes one of the audited kinds, kept for ever.
// `what` is a short sentence-case phrase; `detail` is a name or a short note. Never pass passwords, tokens or file
// contents. Neither ever throws: a record that cannot be written must not stop the action it describes. Inside tx()
// that is still all or nothing: postgres.js keeps the first failed statement of a transaction and throws it when the
// work ends, so the change and its record are both rolled back and the operation never answers ok
// (tests/unit/audit.test.ts).
import { headers } from 'next/headers'
import { newId, now, run } from '@/lib/db'
import type { AuditKind } from '@/lib/domain'
import { senderAddress } from '@/lib/security/sender'
import type { User } from '@/lib/types'

type Who = Pick<User, 'id' | 'name' | 'level'>

// Long unbroken runs of mixed letters and digits look like tokens or keys; they are hidden, never stored.
// File names like "Tower_A_dusk_v3_4K_final" are words joined by underscores and are kept.
const RUN = /[A-Za-z0-9_\-+/=]{32,}/g
const tokenish = (s: string) =>
  /[0-9]/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s) && (s.match(/_/g)?.length ?? 0) < 2

function clean(text: string | null | undefined, max: number): string | null {
  if (text === null || text === undefined) return null
  const t = String(text)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(RUN, (s) => (tokenish(s) ? '[hidden]' : s))
    .trim()
  return t ? t.slice(0, max) : null
}

async function senderIp(): Promise<string | null> {
  try {
    const h = await headers()
    const ip = senderAddress(h.get('x-forwarded-for'), h.get('x-real-ip'), '')
    return ip ? ip.slice(0, 64) : null
  } catch {
    return null
  }
}

/** Records one thing someone did. `user` is null when nobody is signed in (a failed sign-in, say). */
export async function audit(user: Who | null, what: string, detail?: string | null, projectId?: string | null): Promise<void> {
  try {
    const ip = await senderIp()
    await run(
      'INSERT INTO activity (id, at, user_id, user_name, level, what, detail, project_id, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      newId(),
      now(),
      user?.id ?? null,
      user ? clean(user.name, 120) : null,
      user?.level ?? null,
      clean(what, 120) ?? 'Something happened',
      clean(detail, 500),
      projectId ? projectId.slice(0, 64) : null,
      ip,
    )
  } catch {
    // Never let the record break the action.
  }
}

/** What record() writes: one change to one thing. */
export type AuditEntry = {
  kind: AuditKind
  what: string
  subject: { type: 'client' | 'enquiry' | 'project' | 'workstream' | 'cycle' | 'milestone' | 'deliverable' | 'task'; id: string }
  from?: string | null
  to?: string | null
  detail?: string | null
  projectId?: string | null
  clientId?: string | null
}

/**
 * Records one change of an audited kind: what changed, on which thing, from what to what. When the entry gives a
 * `from` or a `to` and they are the same, nothing changed and nothing is written.
 */
export async function record(user: Who | null, entry: AuditEntry): Promise<void> {
  try {
    const from = entry.from ?? null
    const to = entry.to ?? null
    if (('from' in entry || 'to' in entry) && from === to) return
    const ip = await senderIp()
    await run(
      `INSERT INTO activity (id, at, user_id, user_name, level, what, detail, project_id, ip,
                             kind, subject_type, subject_id, old_value, new_value, client_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      newId(),
      now(),
      user?.id ?? null,
      user ? clean(user.name, 120) : null,
      user?.level ?? null,
      clean(entry.what, 120) ?? 'Something happened',
      clean(entry.detail, 500),
      entry.projectId ? entry.projectId.slice(0, 64) : null,
      ip,
      entry.kind,
      entry.subject.type,
      entry.subject.id.slice(0, 64),
      clean(from, 500),
      clean(to, 500),
      entry.clientId ? entry.clientId.slice(0, 64) : null,
    )
  } catch {
    // Never let the record break the action.
  }
}
