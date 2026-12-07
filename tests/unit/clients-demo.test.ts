// lib/clients.ts and lib/enquiries.ts reads on the seeded demo desk: who looks after a Client, Contacts and notes on their own.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'
import type { User } from '@/lib/types'

let temp: { dir: string; done: () => Promise<void> }
let db: typeof import('@/lib/db')
let clients: typeof import('@/lib/clients')
let enquiries: typeof import('@/lib/enquiries')
let ishaan: User
let zoya: User

const person = async (name: string): Promise<User> => {
  const u = await db.get<User>('SELECT id, email, name, level, job, theme, active, client_id FROM users WHERE name = ?', name)
  if (!u) throw new Error(`no ${name}`)
  return u
}

beforeAll(async () => {
  temp = useTempDb('ddesk_uclientsdemo')
  process.env.DESK_DEMO = '1' // before the first import: the demo desk is seeded when the tables are made
  db = await import('@/lib/db')
  clients = await import('@/lib/clients')
  enquiries = await import('@/lib/enquiries')
  await db.get('SELECT 1 AS one')
  ishaan = await person('Ishaan Rao')
  zoya = await person('Zoya Fernandes')
}, 120_000)

afterAll(async () => {
  await temp.done()
})

describe('listClients on the demo desk', () => {
  it('has 13 rows, and says who looks after each Client', async () => {
    const rows = await clients.listClients(ishaan)
    expect(rows).toHaveLength(13)
    const by = (name: string) => rows.find((r) => r.name === name)!
    expect(by('Northlight Clinics')).toMatchObject({
      industry: 'Healthcare', city: 'Bengaluru', primary_contact: 'Dr. Shalini Kamath', primary_contact_title: 'Director', manager_name: 'Meera Pillai',
    })
    expect(by('Lumen Opticals').manager_name).toBe('Kabir Sethi')
    expect(by('Vayu Air Purifiers').manager_name).toBe('Meera Pillai')
    expect(by('Halcyon Hotels')).toMatchObject({ status: 'prospect', manager_name: 'Ishaan Rao' })
    const names = new Map((await db.all<{ id: string; name: string }>('SELECT id, name FROM users')).map((u) => [u.id, u.name]))
    for (const r of rows) {
      expect(r.manager_id === null).toBe(r.manager_name === null)
      if (r.manager_id) expect(names.get(r.manager_id)).toBe(r.manager_name)
    }
  })

  it('makes an owner the one who looks after the Client', async () => {
    const northlight = (await clients.listClients(ishaan)).find((r) => r.name === 'Northlight Clinics')!
    const kabir = await person('Kabir Sethi')
    expect(await clients.updateClient(ishaan, northlight.id, { ownerId: kabir.id })).toEqual({ ok: true, data: { id: northlight.id } })
    const after = (await clients.listClients(ishaan)).find((r) => r.id === northlight.id)!
    expect(after).toMatchObject({ owner_id: kabir.id, manager_id: kabir.id, manager_name: 'Kabir Sethi' })
    await clients.updateClient(ishaan, northlight.id, { ownerId: null })
    expect((await clients.listClients(ishaan)).find((r) => r.id === northlight.id)!.manager_name).toBe('Meera Pillai')
  })

  it('finds a Client by the name of a Contact', async () => {
    const rows = await clients.listClients(ishaan, { q: 'shalini' })
    expect(rows.map((r) => r.name)).toEqual(['Northlight Clinics'])
  })
})

describe('listContacts and listNotes', () => {
  it('lists the Contacts of one Client with the primary one first, and of all of them', async () => {
    const northlight = (await clients.listClients(ishaan)).find((r) => r.name === 'Northlight Clinics')!
    const mine = await clients.listContacts(ishaan, northlight.id)
    expect(mine.map((c) => c.name)).toEqual(['Dr. Shalini Kamath', 'Arvind Bhat'])
    expect(mine.map((c) => c.is_primary)).toEqual([1, 0])
    const every = await clients.listContacts(ishaan)
    const live = await db.get<{ n: number }>('SELECT count(*)::int AS n FROM contacts WHERE archived_at IS NULL')
    expect(every).toHaveLength(live!.n)
    expect(new Set(every.map((c) => c.client_id)).size).toBe(13)
    expect(await clients.listContacts(zoya)).toEqual([])
  })

  it('lists no archived Contact', async () => {
    const arvind = (await clients.listContacts(ishaan)).find((c) => c.name === 'Arvind Bhat')!
    expect((await clients.archiveContact(ishaan, arvind.id)).ok).toBe(true)
    expect((await clients.listContacts(ishaan)).some((c) => c.id === arvind.id)).toBe(false)
    expect((await clients.listContacts(ishaan, arvind.client_id)).map((c) => c.name)).toEqual(['Dr. Shalini Kamath'])
  })

  it('lists notes as the Client page does, by Project, and none without a filter or for a Member', async () => {
    for (const c of await clients.listClients(ishaan)) {
      expect(await clients.listNotes(ishaan, { clientId: c.id })).toEqual((await clients.clientPage(ishaan, c.id))!.notes)
    }
    const project = await db.get<{ id: string; client_id: string }>("SELECT id, client_id FROM projects WHERE code = 'SD-26-011'")
    const forProject = await clients.listNotes(ishaan, { projectId: project!.id })
    const sql = await db.get<{ n: number }>('SELECT count(*)::int AS n FROM client_notes WHERE project_id = ? AND archived_at IS NULL', project!.id)
    expect(forProject).toHaveLength(sql!.n)
    expect(forProject.every((n) => n.project_id === project!.id)).toBe(true)
    expect(await clients.listNotes(ishaan, {})).toEqual([])
    expect(await clients.listNotes(zoya, { projectId: project!.id })).toEqual([])
  })
})

describe('listEnquiries and enquiryDetail on the demo desk', () => {
  it('carries the source, the description and the Project name', async () => {
    const rows = await enquiries.listEnquiries(ishaan)
    const halcyon = rows.find((r) => r.client_name === 'Halcyon Hotels')!
    expect(halcyon.source).toBe('Referral from Aranya Living')
    expect(halcyon.project_name).toBeNull()
    const tessera = rows.find((r) => r.client_name === 'Tessera Tiles' && r.stage === 'won')!
    expect(tessera).toMatchObject({ project_code: 'SD-26-015', project_name: 'Festive campaign' })
  })

  it("gives the Contact's title in the detail", async () => {
    const withContact = await db.get<{ id: string; title: string | null }>(
      'SELECT e.id, k.title FROM enquiries e JOIN contacts k ON k.id = e.contact_id LIMIT 1',
    )
    if (!withContact) throw new Error('the seed has no Enquiry with a Contact')
    const d = await enquiries.enquiryDetail(ishaan, withContact.id)
    expect(d?.contact_title).toBe(withContact.title)
    const tessera = (await enquiries.listEnquiries(ishaan)).find((r) => r.project_code === 'SD-26-015')!
    expect((await enquiries.enquiryDetail(ishaan, tessera.id))?.project_name).toBe('Festive campaign')
  })
})
