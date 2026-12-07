// lib/projects.ts reads on the seeded demo desk: one line per Workstream, the next Milestone, Deliverables approved.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'
import type { User } from '@/lib/types'

let temp: { dir: string; done: () => Promise<void> }
let db: typeof import('@/lib/db')
let projects: typeof import('@/lib/projects')
let TODAY: string
let ishaan: User
let zoya: User

const person = async (name: string): Promise<User> => {
  const u = await db.get<User>('SELECT id, email, name, level, job, theme, active, client_id FROM users WHERE name = ?', name)
  if (!u) throw new Error(`no ${name}`)
  return u
}

beforeAll(async () => {
  temp = useTempDb('ddesk_uprojectsdemo')
  process.env.DESK_DEMO = '1' // before the first import: lib/schema.ts reads it when it prepares
  db = await import('@/lib/db')
  TODAY = (await import('@/lib/format')).today()
  await db.get('SELECT 1 AS one') // the tables are made and the demo desk is seeded here
  projects = await import('@/lib/projects')
  ishaan = await person('Ishaan Rao')
  zoya = await person('Zoya Fernandes')
}, 120_000)

afterAll(async () => {
  await temp.done()
})

const row = async (viewer: User, code: string) => {
  const r = (await projects.listProjects(viewer)).find((p) => p.code === code)
  if (!r) throw new Error(`no ${code}`)
  return r
}

describe('listProjects on the demo desk', () => {
  it('SD-26-009: one late Milestone line, the next Milestone Delayed, 2 of 5 approved', async () => {
    const r = await row(ishaan, 'SD-26-009')
    expect(r.workstreams).toHaveLength(1)
    expect(r.workstreams[0]).toMatchObject({
      category: 'website', kind: 'fixed', stage_name: 'QA', cycle_month: null, out_of_scope: 0, blocked_reason: null,
      late: { days: 4, what: 'milestone', name: 'Website launch' },
    })
    expect(r.next_milestone).toMatchObject({ name: 'Website launch', category: 'website', delayed: true })
    expect(r.deliverables).toEqual({ approved: 2, total: 5, cycle: false })
  })

  it('SD-26-011: four lines in order, a late Deliverable does not make the Project Delayed', async () => {
    const r = await row(ishaan, 'SD-26-011')
    expect(r.workstreams.map((w) => [w.category, w.stage_name])).toEqual([
      ['branding_strategy', 'Handover'], ['branding', 'Concepts'], ['website', 'Design'], ['social_media', 'Production'],
    ])
    expect(r.workstreams[1].late).toMatchObject({ days: 2, what: 'deliverable', name: 'Brand guidelines' })
    expect(r.workstreams[2].late).toBeNull()
    expect(r.workstreams[3]).toMatchObject({ kind: 'retainer', cycle_month: TODAY.slice(0, 7) })
    expect(r.next_milestone).toMatchObject({ name: 'Identity sign-off', delayed: false })
    expect(r.deliverables).toEqual({ approved: 3, total: 11, cycle: true })
    expect(r.delayed).toBe(false)
  })

  it('SD-26-012, 013, 014, 015', async () => {
    const a = await row(ishaan, 'SD-26-012')
    expect(a.deliverables).toEqual({ approved: 2, total: 4, cycle: true })
    expect(a.next_milestone?.name).toBe('Batch 1 approved')
    expect((await row(ishaan, 'SD-26-013')).deliverables).toEqual({ approved: 0, total: 0, cycle: false })
    const c = await row(ishaan, 'SD-26-014')
    expect(c.workstreams.find((w) => w.category === 'branding')?.out_of_scope).toBe(1)
    expect(c.deliverables).toMatchObject({ approved: 1, total: 5 })
    const d = await row(ishaan, 'SD-26-015')
    expect(d.workstreams.some((w) => w.blocked_reason?.startsWith('Waiting for product photographs') && w.blocked_at)).toBe(true)
    expect(d.deliverables).toMatchObject({ approved: 1, total: 3 })
  })

  it('every owner_id is the person named by owner_name', async () => {
    for (const r of await projects.listProjects(ishaan)) {
      if (r.owner_id === null) expect(r.owner_name).toBeNull()
      else expect((await db.get<{ name: string }>('SELECT name FROM users WHERE id = ?', r.owner_id))?.name).toBe(r.owner_name)
    }
  })

  it('every Project: deliverables equals a plain SQL count (a Retainer\'s current Cycle only)', async () => {
    for (const r of await projects.listProjects(ishaan)) {
      const sql = await db.get<{ total: number; approved: number }>(
        `SELECT count(*)::int AS total, count(*) FILTER (WHERE d.state IN ('approved','delivered'))::int AS approved
           FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id
          WHERE w.project_id = ? AND w.archived_at IS NULL AND d.archived_at IS NULL
            AND (w.kind = 'fixed' OR d.cycle_id = (SELECT c.id FROM cycles c WHERE c.workstream_id = w.id
                  ORDER BY (c.month = ?) DESC, c.month DESC LIMIT 1))`,
        r.id,
        TODAY.slice(0, 7),
      )
      expect({ approved: r.deliverables.approved, total: r.deliverables.total }).toEqual({ approved: sql?.approved, total: sql?.total })
    }
  })

  it('Zoya sees the one row SD-26-011 with the same four lines', async () => {
    const mine = await projects.listProjects(zoya)
    expect(mine.map((p) => p.code)).toEqual(['SD-26-011'])
    expect(mine[0].workstreams).toEqual((await row(ishaan, 'SD-26-011')).workstreams)
  })
})

describe('projectPage on the demo desk', () => {
  it('names the owner, the Client city, Departments, Contacts and archived Categories', async () => {
    const page = await projects.projectPage(ishaan, 'SD-26-011')
    expect(page?.owner_name).toBe('Meera Pillai')
    expect(page?.client.city).toBe('Bengaluru')
    expect(page?.members.find((m) => m.name === 'Zoya Fernandes')?.departments).toEqual(['creative'])
    for (const c of page?.contacts ?? []) expect([0, 1]).toContain(c.is_primary)
    expect(page?.archived_categories).toEqual([])
  })

  it('an archived Workstream moves to archived_categories; an archived Contact leaves contacts', async () => {
    const { archiveWorkstream } = await import('@/lib/workstreams')
    const { archiveContact } = await import('@/lib/clients')
    const page = await projects.projectPage(ishaan, 'SD-26-011')
    const website = page?.workstreams.find((w) => w.category === 'website')
    expect(website).toBeTruthy()
    expect(await archiveWorkstream(ishaan, website!.id)).toMatchObject({ ok: true })
    const after = await projects.projectPage(ishaan, 'SD-26-011')
    expect(after?.archived_categories).toEqual(['website'])
    expect(after?.archived_workstreams).toEqual([{ id: website!.id, category: 'website' }])
    expect(after?.workstreams).toHaveLength(3)

    const first = page?.contacts[0]
    expect(first).toBeTruthy()
    expect(await archiveContact(ishaan, first!.id)).toMatchObject({ ok: true })
    const gone = await projects.projectPage(ishaan, 'SD-26-011')
    expect(gone?.contacts.some((c) => c.id === first!.id)).toBe(false)
  })
})
