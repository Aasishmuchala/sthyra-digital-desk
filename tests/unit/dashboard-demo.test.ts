// R4: the rows the Dashboard draws, on the seeded demo desk (the mock-ups' sample world, dates anchored to today).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'
import type { User } from '@/lib/types'

let temp: { dir: string; done: () => Promise<void> }
let db: typeof import('@/lib/db')
let dashboardFor: typeof import('@/lib/dashboard').dashboardFor
let recentActivity: typeof import('@/lib/activity').recentActivity
let lastChangeByClient: typeof import('@/lib/activity').lastChangeByClient
let search: typeof import('@/lib/search').search
let listEnquiries: typeof import('@/lib/enquiries').listEnquiries
let nextCycleMadeOn: typeof import('@/lib/retainers').nextCycleMadeOn
let nextMonth: typeof import('@/lib/retainers').nextMonth
let addDays: typeof import('@/lib/format').addDays
let TODAY: string
let Ishaan: User, Zoya: User, Meera: User

const person = (name: string) => db.get<User>('SELECT * FROM users WHERE name = ?', name) as Promise<User>
const clientId = async (name: string) => (await db.get<{ id: string }>('SELECT id FROM clients WHERE name = ?', name))!.id

beforeAll(async () => {
  temp = useTempDb('ddesk_udashdemo')
  process.env.DESK_DEMO = '1' // before the first import: lib/schema.ts reads it when it prepares
  db = await import('@/lib/db')
  ;({ dashboardFor } = await import('@/lib/dashboard'))
  ;({ recentActivity, lastChangeByClient } = await import('@/lib/activity'))
  ;({ search } = await import('@/lib/search'))
  ;({ listEnquiries } = await import('@/lib/enquiries'))
  ;({ nextCycleMadeOn, nextMonth } = await import('@/lib/retainers'))
  const format = await import('@/lib/format')
  addDays = format.addDays
  TODAY = format.today()
  await db.get('SELECT 1 AS one') // the tables are made and the demo desk is seeded here
  Ishaan = await person('Ishaan Rao')
  Zoya = await person('Zoya Fernandes')
  Meera = await person('Meera Pillai')
}, 120_000)

afterAll(async () => {
  await temp.done()
})

describe('dashboardFor on the demo desk', () => {
  it('Admin: the four attention rows, in order', async () => {
    const d = await dashboardFor(Ishaan)
    expect(d.attention.rows.map((r) => r.kind)).toEqual(['workstream_delayed', 'workstream_blocked', 'deliverable_delayed', 'out_of_scope'])
    expect(d.attention).toMatchObject({ delayedWorkstreams: 1, blockedWorkstreams: 1, delayedDeliverables: 1, outOfScope: 1 })
    const [late, blocked, dl, oos] = d.attention.rows
    expect(late).toMatchObject({
      project_code: 'SD-26-009', category: 'website', stage_name: 'QA', days_late: 4, milestone_name: 'Website launch',
      client_name: 'Northlight Clinics', name: null, state: null,
    })
    expect(blocked).toMatchObject({ project_code: 'SD-26-015', category: 'campaigns', stage_name: 'Production', owner_name: 'Meera Pillai' })
    expect(blocked.blocked_reason).toMatch(/^Waiting for product photographs/)
    expect(blocked.blocked_at).toBeTruthy()
    expect(dl).toMatchObject({ name: 'Brand guidelines', project_code: 'SD-26-011', state: 'in_progress', days_late: 2, owner_name: 'Ananya Iyer' })
    expect(oos).toMatchObject({ name: 'Menu system', project_code: 'SD-26-014', state: 'changes_requested', rounds_used: 3, rounds_agreed: 2 })
  })

  it('Admin: Deliverables with the Client and in internal review', async () => {
    const d = await dashboardFor(Ishaan)
    const w = d.deliverables.withClient
    expect(w.map((x) => x.name)).toEqual(['Home page design', 'Logo options', 'Campaign key visual', 'Static posts, set 1', 'Packaging concepts'])
    expect(w[0]).toMatchObject({ client_name: 'Northlight Clinics', category: 'website', rounds_used: 2, rounds_agreed: 2, since_on: addDays(TODAY, -6) })
    expect(w[3].cycle_month).toMatch(/^\d{4}-\d{2}$/)
    expect(w[4].since_on).toBe(TODAY)
    const r = d.deliverables.internalReview
    expect(r).toHaveLength(3)
    expect(r.find((x) => x.name === 'Reel 03 edit')).toMatchObject({ owner_name: 'Rohan Das', review_for: 'Meera Pillai' })
  })

  it('Admin: tasks, enquiries, workload, milestones and Retainers', async () => {
    const d = await dashboardFor(Ishaan)
    expect(d.tasks.overdue).toHaveLength(3)
    expect(d.tasks.overdue.every((t) => !!t.category)).toBe(true)
    expect(d.tasks.overdue.find((t) => t.title === 'Fix form validation on the enquiry page')?.category).toBe('website')
    expect(d.enquiries?.open).toHaveLength(4)
    const halcyon = d.enquiries!.open.find((e) => e.client_name === 'Halcyon Hotels')!
    const listed = (await listEnquiries(Ishaan, {})).find((e) => e.id === halcyon.id)!
    expect(halcyon.categories).toEqual(listed.categories)
    expect(halcyon.categories).toEqual(['branding', 'website'])
    expect(halcyon.client_id).toBe(await clientId('Halcyon Hotels'))
    expect(d.enquiries?.lastWon?.client_name).toBe('Tessera Tiles')
    expect(d.workload?.[0]).toMatchObject({ name: 'Ananya Iyer', open: 11, overdue: 1, departments: ['creative'] })
    const open = d.workload!.map((p) => p.open)
    expect(open).toEqual([...open].sort((a, b) => b - a))
    expect(d.milestones[0]).toMatchObject({ name: 'Website launch', client_name: 'Northlight Clinics', category: 'website', delayed: true })
    const next = await dashboardFor(Ishaan, nextCycleMadeOn(TODAY))
    expect(next.nextCycle).toEqual({ made_on: nextCycleMadeOn(TODAY), month: nextMonth(TODAY.slice(0, 7)), retainers: 3 })
  })

  it('a Member sees only their own Project, and no enquiries or workload', async () => {
    const d = await dashboardFor(Zoya)
    const code = 'SD-26-011'
    expect(d.attention.rows.every((r) => r.project_code === code)).toBe(true)
    expect([...d.deliverables.withClient, ...d.deliverables.internalReview].every((x) => x.project_code === code)).toBe(true)
    expect(d.milestones.every((m) => m.project_code === code)).toBe(true)
    expect([...d.tasks.dueToday, ...d.tasks.overdue, ...d.tasks.upcoming].every((t) => t.project_code === code)).toBe(true)
    expect(d.enquiries).toBeNull()
    expect(d.workload).toBeNull()
  })
})

describe('activity and search on the demo desk', () => {
  it('rows carry the Project and Client names', async () => {
    const rows = await recentActivity(Ishaan, { limit: 5 })
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows.filter((x) => x.project_id)) {
      expect(r.project_name).toBeTruthy()
      expect(r.client_name).toBeTruthy()
    }
  })

  // Every one of the thirteen Clients has a seeded row, named as the desk's own operations name it (R9).
  it('lastChangeByClient is the first row of recentActivity for each of the thirteen Clients', async () => {
    const all = await db.all<{ id: string; name: string }>('SELECT id, name FROM clients ORDER BY name')
    expect(all).toHaveLength(13)
    const ids = all.map((c) => c.id)
    const last = await lastChangeByClient(Ishaan, ids)
    expect(last.size).toBe(13)
    for (const id of ids) {
      const first = (await recentActivity(Ishaan, { clientId: id, limit: 1 }))[0]
      expect(first).toBeTruthy()
      expect(last.get(id)).toEqual(first)
    }
    const north = last.get(await clientId('Northlight Clinics'))!
    expect(north).toMatchObject({
      what: 'Moved a deliverable', subject_type: 'deliverable', subject_name: 'Home page design', project_code: 'SD-26-009',
      user_name: 'Meera Pillai', new_value: 'With client',
    })
    expect(north.at).toBe(new Date(`${addDays(TODAY, -6)}T12:00:00+05:30`).toISOString()) // 1 Dec in the sample world
    const tessera = await recentActivity(Ishaan, { clientId: await clientId('Tessera Tiles') })
    expect(tessera.find((r) => r.what === 'Blocked the workstream')?.subject_name).toBe('Campaigns')
    const halcyon = await clientId('Halcyon Hotels')
    const managed = await lastChangeByClient(Meera, ids)
    expect(managed.size).toBe(12)
    expect(managed.has(halcyon)).toBe(false)
    expect((await lastChangeByClient(Zoya, ids)).size).toBe(0)
    expect((await lastChangeByClient(Ishaan, [])).size).toBe(0)
  })

  it("the Admin's Dashboard feed is the work: the seeded Stage move is in it, sign-ins and people rows are not", async () => {
    const { audit } = await import('@/lib/audit')
    for (let i = 0; i < 15; i++) await audit(Ishaan, 'Signed in') // more than the feed holds, all newer than the seeded rows
    expect((await recentActivity(Ishaan, { limit: 12 })).filter((r) => r.what === 'Signed in').length).toBeGreaterThan(0)
    const feed = (await dashboardFor(Ishaan)).activity
    expect(feed).toHaveLength(6) // the mock-up's six rows
    expect(feed.find((r) => r.what === 'Moved the Stage')).toMatchObject({
      user_name: 'Meera Pillai', subject_name: 'Website', old_value: 'Wireframes', new_value: 'Design', project_code: 'SD-26-011',
    })
    expect(feed.map((r) => r.what)).toContain('Added an enquiry')
    expect(feed.some((r) => r.what === 'Signed in' || r.what === 'Added a person')).toBe(false)
  })

  it('a clientId filter holds no row of another Client', async () => {
    const aranya = await clientId('Aranya Living')
    const rows = await recentActivity(Meera, { clientId: aranya })
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.client_id === aranya)).toBe(true)
    const north = await clientId('Northlight Clinics')
    expect((await recentActivity(Meera, { clientId: north })).every((r) => r.client_id === north)).toBe(true)
  })

  it('a Project is found by its Client name', async () => {
    const a = await search(Ishaan, 'Aranya')
    expect(a.clients).toHaveLength(1)
    expect(a.projects.map((p) => p.sub.split(' · ')[0])).toEqual(['SD-26-011'])
    const z = await search(Zoya, 'Aranya')
    expect(z.clients).toEqual([])
    expect(z.projects.map((p) => p.sub.split(' · ')[0])).toEqual(['SD-26-011'])
  })
})
