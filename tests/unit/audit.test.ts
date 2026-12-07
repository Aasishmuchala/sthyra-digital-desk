// lib/audit.ts: record() writes one audited change (kind, subject, old and new values), hides token-like text,
// skips a change that changes nothing, and never throws. Outside a request the sender's address is simply unknown.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AuditKind } from '@/lib/domain'
import type { Activity } from '@/lib/types'
import { useTempDb } from './helpers/tempdb'

let temp: { done: () => Promise<void> }
let db: typeof import('@/lib/db')
let log: typeof import('@/lib/audit')

const who = { id: 'u-manager', name: 'Meera Rao', level: 'manager' as const }

beforeAll(async () => {
  temp = useTempDb('ddesk_uaudit')
  db = await import('@/lib/db')
  log = await import('@/lib/audit')
  await db.get('SELECT 1 AS one') // the tables are made here
}, 120_000)

afterAll(async () => {
  await temp.done()
})

const rowsAbout = (id: string) => db.all<Activity>('SELECT * FROM activity WHERE subject_id = ? ORDER BY at', id)

describe('record', () => {
  it('writes the kind, the subject and the old and new values', async () => {
    await log.record(who, {
      kind: 'stage',
      what: 'Moved the Stage',
      subject: { type: 'workstream', id: 'ws-1' },
      from: 'Discovery',
      to: 'Design',
      projectId: 'p-1',
      clientId: 'c-1',
    })
    const rows = await rowsAbout('ws-1')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      kind: 'stage',
      what: 'Moved the Stage',
      subject_type: 'workstream',
      subject_id: 'ws-1',
      old_value: 'Discovery',
      new_value: 'Design',
      project_id: 'p-1',
      client_id: 'c-1',
      user_id: 'u-manager',
      user_name: 'Meera Rao',
      level: 'manager',
      detail: null,
    })
  })

  it('hides a 40-character mixed token in detail', async () => {
    const token = 'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dF3hJ5kL7m'
    expect(token).toHaveLength(40)
    await log.record(who, {
      kind: 'assignment',
      what: 'Assigned a task',
      subject: { type: 'task', id: 't-1' },
      from: null,
      to: 'u-member',
      detail: `key ${token} pasted`,
    })
    const [row] = await rowsAbout('t-1')
    expect(row.detail).toBe('key [hidden] pasted')
    expect(JSON.stringify(row)).not.toContain(token)
  })

  it('writes nothing when from and to are the same', async () => {
    await log.record(who, { kind: 'dates', what: 'Changed the due date', subject: { type: 'task', id: 't-2' }, from: '2026-12-10', to: '2026-12-10' })
    await log.record(who, { kind: 'status', what: 'Changed the status', subject: { type: 'project', id: 't-2' }, from: null, to: null })
    expect(await rowsAbout('t-2')).toHaveLength(0)
  })

  it('does not throw when the row cannot be written', async () => {
    await expect(
      log.record(who, { kind: 'nonsense' as AuditKind, what: 'Broken', subject: { type: 'task', id: 't-3' }, from: 'a', to: 'b' }),
    ).resolves.toBeUndefined()
    expect(await rowsAbout('t-3')).toHaveLength(0)
  })
})

describe('audit', () => {
  it('writes kind other with the level', async () => {
    await log.audit(who, 'Signed in', 'from the desk')
    const row = await db.get<Activity>("SELECT * FROM activity WHERE what = 'Signed in' AND user_id = 'u-manager'")
    expect(row).toMatchObject({ kind: 'other', level: 'manager', detail: 'from the desk', subject_type: null })
  })
})
