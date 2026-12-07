// lib/clients.ts: Client status, the two reads, every operation, and that a Member changes nothing.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'
import type { World } from './helpers/world'

// lib/clients.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_uclients')
const clients = await import('@/lib/clients')
const { addContact, addNote, archiveClient, archiveContact, archiveNote, clientPage, clientStatus, createClient, listClients, listContacts, listNotes, restoreClient, updateClient, updateContact } = clients

let w: World

beforeAll(async () => {
  const { makeWorld } = await import('./helpers/world')
  w = await makeWorld()
})
afterAll(async () => {
  await temp.done()
})

async function fingerprint(): Promise<string> {
  const { all } = await import('@/lib/db')
  const parts: unknown[] = []
  for (const t of ['clients', 'contacts', 'client_notes', 'activity']) parts.push(await all(`SELECT * FROM ${t} ORDER BY id`))
  return JSON.stringify(parts)
}

describe('clientStatus', () => {
  it('works out prospect, active and past', () => {
    expect(clientStatus([])).toBe('prospect')
    expect(clientStatus(['completed', 'cancelled'])).toBe('past')
    expect(clientStatus(['paused'])).toBe('active')
    expect(clientStatus(['completed', 'active'])).toBe('active')
  })
})

describe('a Member', () => {
  it('reads nothing', async () => {
    expect(await listClients(w.memberA)).toEqual([])
    expect(await clientPage(w.memberA, w.client)).toBeNull()
    expect(await listClients(w.clientLevel)).toEqual([])
    expect(await clientPage(w.inactive, w.client)).toBeNull()
  })

  it('changes nothing and is told so', async () => {
    const before = await fingerprint()
    const no = { ok: false, error: 'You cannot do that.' }
    const a = w.memberA
    expect(await createClient(a, { name: 'Sneaky Ltd' })).toEqual(no)
    expect(await updateClient(a, w.client, { city: 'Mysuru' })).toEqual(no)
    expect(await archiveClient(a, w.client)).toEqual(no)
    expect(await restoreClient(a, w.client)).toEqual(no)
    expect(await addContact(a, w.client, { name: 'Nobody' })).toEqual(no)
    expect(await updateContact(a, w.contacts[0], { name: 'Changed' })).toEqual(no)
    expect(await archiveContact(a, w.contacts[0])).toEqual(no)
    expect(await addNote(a, w.client, { kind: 'note', body: 'hello', happenedOn: '2026-11-03' })).toEqual(no)
    expect(await archiveNote(a, 'whatever')).toEqual(no)
    expect(await fingerprint()).toBe(before)
  })
})

describe('reads for a Manager', () => {
  it('lists the Client with its figures', async () => {
    const rows = await listClients(w.manager, {})
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: w.client, name: 'Kaveri Estates', status: 'active', owner_name: 'Meera Manager',
      primary_contact: 'Priya Kaveri', open_enquiries: 1, projects: 2, archived_at: null,
    })
    expect(await listClients(w.manager, { q: 'KAVERI' })).toHaveLength(1)
    expect(await listClients(w.manager, { q: 'bengal' })).toHaveLength(1)
    expect(await listClients(w.manager, { q: 'zzz' })).toEqual([])
  })

  it('gives the page', async () => {
    const page = await clientPage(w.manager, w.client)
    expect(page?.status).toBe('active')
    expect(page?.contacts.map((c) => c.name)).toEqual(['Priya Kaveri', 'Rahul Iyer'])
    expect(page?.projects.map((p) => p.code)).toEqual(['SD-26-001', 'SD-26-002'])
    expect(page?.enquiries).toHaveLength(3)
    expect(await clientPage(w.manager, 'missing')).toBeNull()
  })
})

describe('Clients', () => {
  let id = ''
  it('creates one and refuses the same name in any case', async () => {
    const made = await createClient(w.manager, { name: '  Lotus Foods ', city: 'Pune', ownerId: w.admin.id })
    expect(made.ok).toBe(true)
    if (made.ok) id = made.data.id
    const { all } = await import('@/lib/db')
    expect(await all("SELECT client_id, subject_type, subject_id, kind, detail FROM activity WHERE what = 'Added a client'")).toEqual([
      { client_id: id, subject_type: 'client', subject_id: id, kind: 'other', detail: 'Lotus Foods' },
    ])
    const dup = { ok: false, error: 'A client with that name already exists.' }
    expect(await createClient(w.admin, { name: 'LOTUS foods' })).toEqual(dup)
    expect(await createClient(w.admin, { name: '' })).toMatchObject({ ok: false })
    expect(await createClient(w.admin, { name: 'x'.repeat(121) })).toMatchObject({ ok: false })
    const page = await clientPage(w.manager, id)
    expect(page?.client.name).toBe('Lotus Foods')
    expect(page?.status).toBe('prospect')
    expect(page?.client.owner_name).toBe('Asha Admin')
  })

  it('writes an assignment record when the owner changes', async () => {
    const { all } = await import('@/lib/db')
    expect((await updateClient(w.manager, id, { ownerId: w.manager.id, about: 'Snacks' })).ok).toBe(true)
    const rows = await all<{ old_value: string; new_value: string }>("SELECT old_value, new_value FROM activity WHERE kind = 'assignment' AND subject_id = ?", id)
    expect(rows).toEqual([{ old_value: 'Asha Admin', new_value: 'Meera Manager' }])
    expect((await updateClient(w.manager, id, { ownerId: w.manager.id })).ok).toBe(true)
    expect(await all("SELECT 1 FROM activity WHERE kind = 'assignment' AND subject_id = ?", id)).toHaveLength(1)
    expect(await updateClient(w.manager, id, { name: 'kaveri estates' })).toEqual({ ok: false, error: 'A client with that name already exists.' })
    expect(await updateClient(w.manager, 'missing', { city: 'x' })).toEqual({ ok: false, error: 'That was not found.' })
  })

  it('archives and restores', async () => {
    expect((await archiveClient(w.manager, id)).ok).toBe(true)
    expect((await listClients(w.manager, {})).map((r) => r.id)).not.toContain(id)
    expect((await listClients(w.manager, { archived: true })).map((r) => r.id)).toEqual([id])
    expect((await createClient(w.manager, { name: 'Lotus Foods' })).ok).toBe(true)
    expect(await restoreClient(w.manager, id)).toEqual({ ok: false, error: 'A client with that name already exists.' })
  })

  it('refuses to archive while a Project is Active, then allows it once both are Completed', async () => {
    const { run } = await import('@/lib/db')
    expect(await archiveClient(w.manager, w.client)).toEqual({ ok: false, error: 'Finish or cancel its projects first.' })
    await run("UPDATE projects SET status = 'paused' WHERE id = ?", w.B.id)
    await run("UPDATE projects SET status = 'completed' WHERE id = ?", w.A.id)
    expect(await archiveClient(w.manager, w.client)).toEqual({ ok: false, error: 'Finish or cancel its projects first.' })
    await run("UPDATE projects SET status = 'completed' WHERE id = ?", w.B.id)
    expect((await clientPage(w.manager, w.client))?.status).toBe('past')
    expect((await archiveClient(w.manager, w.client)).ok).toBe(true)
    expect((await listClients(w.manager, {})).map((r) => r.id)).not.toContain(w.client)
    expect((await listClients(w.manager, { archived: true })).map((r) => r.id)).toContain(w.client)
    expect((await restoreClient(w.manager, w.client)).ok).toBe(true)
  })
})

describe('two Clients cannot get one name at the same moment', () => {
  const DUP = { ok: false, error: 'A client with that name already exists.' }
  /** Each round's answers, or what was thrown; then the rounds that were not exactly one ok and one refusal. */
  const badRounds = async (pair: (i: number) => [Promise<unknown>, Promise<unknown>]) => {
    const bad: { round: number; answers: unknown[] }[] = []
    for (let i = 0; i < 20; i++) {
      const settled = await Promise.allSettled(pair(i))
      const answers = settled.map((x) => (x.status === 'fulfilled' ? x.value : `threw: ${String(x.reason)}`))
      const oks = answers.filter((a) => (a as { ok?: boolean }).ok === true).length
      const dups = answers.filter((a) => JSON.stringify(a) === JSON.stringify(DUP)).length
      if (oks !== 1 || dups !== 1) bad.push({ round: i, answers })
    }
    return bad
  }

  it('two createClient calls at once with one name: one is made, the other is refused, twenty rounds', async () => {
    expect(await badRounds((i) => [createClient(w.manager, { name: `Race ${i}` }), createClient(w.admin, { name: `race ${i}` })])).toEqual([])
  })

  it('two renames to one name at once: one goes through, the other is refused', async () => {
    const made: string[] = []
    for (let i = 0; i < 40; i++) {
      const r = await createClient(w.manager, { name: `Rename source ${i}` })
      if (!r.ok) throw new Error(r.error)
      made.push(r.data.id)
    }
    expect(await badRounds((i) => [updateClient(w.manager, made[2 * i], { name: `Renamed ${i}` }), updateClient(w.admin, made[2 * i + 1], { name: `RENAMED ${i}` })])).toEqual([])
  })
})

describe('Contacts', () => {
  it('clears the primary flag on the others when a new one is made primary', async () => {
    const added = await addContact(w.manager, w.client, { name: 'Sana Rao', email: 'sana@kaveri.test', isPrimary: true })
    expect(added.ok).toBe(true)
    let page = await clientPage(w.manager, w.client)
    expect(page?.contacts.filter((c) => c.is_primary === 1).map((c) => c.name)).toEqual(['Sana Rao'])
    if (!added.ok) return
    expect((await updateContact(w.manager, w.contacts[1], { isPrimary: true, phone: '99999' })).ok).toBe(true)
    page = await clientPage(w.manager, w.client)
    expect(page?.contacts.filter((c) => c.is_primary === 1).map((c) => c.name)).toEqual(['Rahul Iyer'])
    expect(await addContact(w.manager, w.client, { name: 'Bad', email: 'not-an-email' })).toMatchObject({ ok: false })
    expect((await archiveContact(w.manager, added.data.id)).ok).toBe(true)
    page = await clientPage(w.manager, w.client)
    expect(page?.contacts.map((c) => c.name)).not.toContain('Sana Rao')
  })
})

describe('notes', () => {
  it('lists newest happened_on first and checks the links', async () => {
    const older = await addNote(w.manager, w.client, { kind: 'call', body: 'Intro call', happenedOn: '2026-10-01' })
    const newer = await addNote(w.manager, w.client, { kind: 'meeting', body: 'Kick-off', happenedOn: '2026-11-01', projectId: w.A.id, enquiryId: w.enquiries.open })
    expect(older.ok && newer.ok).toBe(true)
    const page = await clientPage(w.manager, w.client)
    expect(page?.notes.map((n) => n.body)).toEqual(['Kick-off', 'Intro call'])

    const other = await createClient(w.manager, { name: 'Other Org' })
    if (!other.ok) throw new Error('setup')
    const gone = { ok: false, error: 'That was not found.' }
    expect(await addNote(w.manager, other.data.id, { kind: 'note', body: 'x', happenedOn: '2026-11-01', projectId: w.A.id })).toEqual(gone)
    expect(await addNote(w.manager, other.data.id, { kind: 'note', body: 'x', happenedOn: '2026-11-01', enquiryId: w.enquiries.open })).toEqual(gone)
    expect(await addNote(w.manager, w.client, { kind: 'note', body: '', happenedOn: '2026-11-01' })).toMatchObject({ ok: false })
    expect(await addNote(w.manager, w.client, { kind: 'note', body: 'y'.repeat(5001), happenedOn: '2026-11-01' })).toMatchObject({ ok: false })
    expect(await addNote(w.manager, w.client, { kind: 'note', body: 'ok', happenedOn: '2026-13-45' })).toMatchObject({ ok: false })
  })

  it('lets only the author or an Admin archive a note', async () => {
    const made = await addNote(w.manager, w.client, { kind: 'decision', body: 'Go with option B', happenedOn: '2026-11-05' })
    if (!made.ok) throw new Error('setup')
    const second = { ...w.manager, id: 'another-manager' }
    expect(await archiveNote(second, made.data.id)).toEqual({ ok: false, error: 'You cannot do that.' })
    expect((await archiveNote(w.admin, made.data.id)).ok).toBe(true)
    const mine = await addNote(w.manager, w.client, { kind: 'note', body: 'mine', happenedOn: '2026-11-06' })
    if (!mine.ok) throw new Error('setup')
    expect((await archiveNote(w.manager, mine.data.id)).ok).toBe(true)
    const page = await clientPage(w.manager, w.client)
    expect(page?.notes.map((n) => n.body)).not.toContain('mine')
  })
})

describe('who looks after a Client, Contacts on their own, notes on their own', () => {
  it('lists the primary Contact title, who looks after the Client, and finds a Client by a Contact name', async () => {
    const page = await clientPage(w.manager, w.client)
    const row = (await listClients(w.manager, { q: 'kaveri' })).find((r) => r.id === w.client)!
    // earlier tests changed the owner and the primary Contact: the row follows the page
    expect(row.owner_id).toBe(page?.client.owner_id)
    expect(row.manager_id).toBe(row.owner_id ?? row.manager_id)
    expect(row.manager_name).toBe(page?.client.owner_name ?? row.manager_name)
    expect(row.primary_contact).toBe(page?.contacts.find((c) => c.is_primary === 1)?.name ?? null)
    expect(row.primary_contact_title === null || typeof row.primary_contact_title === 'string').toBe(true)
    expect((await listClients(w.manager, { q: 'rahul iyer' })).map((r) => r.id)).toEqual([w.client])
    const made = await createClient(w.manager, { name: 'Nobody Watches Ltd', industry: 'Retail', city: 'Goa' })
    if (!made.ok) throw new Error('setup')
    const bare = (await listClients(w.manager, { q: 'nobody watches' }))[0]
    expect(bare).toMatchObject({ industry: 'Retail', city: 'Goa', owner_id: null, manager_id: null, manager_name: null })
  })

  it('lists Contacts primary first, and nothing to a Member', async () => {
    const mine = await listContacts(w.manager, w.client)
    expect(mine.map((c) => c.id)).toEqual((await clientPage(w.manager, w.client))?.contacts.map((c) => c.id))
    expect(mine).toHaveLength(2)
    expect(mine[0].is_primary).toBe(1)
    const every = await listContacts(w.manager)
    expect(every.length).toBeGreaterThanOrEqual(2)
    expect(await listContacts(w.memberA)).toEqual([])
    expect(await listContacts(w.memberA, w.client)).toEqual([])
  })

  it('lists notes by filter, in the order of the Client page', async () => {
    expect(await listNotes(w.manager, {})).toEqual([])
    expect(await listNotes(w.memberA, { clientId: w.client })).toEqual([])
    const page = await clientPage(w.manager, w.client)
    expect(await listNotes(w.manager, { clientId: w.client })).toEqual(page?.notes)
    const forProject = await listNotes(w.manager, { projectId: w.A.id })
    expect(forProject.length).toBeGreaterThan(0)
    expect(forProject.every((n) => n.project_id === w.A.id)).toBe(true)
    expect(await listNotes(w.manager, { clientId: w.client, projectId: w.B.id })).toEqual([])
  })
})

describe('wrong-shaped arguments', () => {
  it('answers not found, throws nothing and changes nothing, for an id that is not a string', async () => {
    // What a tampered call to a server action can send where an id belongs (none at all arrives as undefined).
    const shapes: unknown[] = [undefined, null, 5, {}, [], 'x'.repeat(5000)]
    const me = w.manager
    const calls: [string, (bad: string) => Promise<unknown>][] = [
      ['updateClient', (bad) => updateClient(me, bad, { city: 'Goa' })],
      ['archiveClient', (bad) => archiveClient(me, bad)],
      ['restoreClient', (bad) => restoreClient(me, bad)],
      ['addContact', (bad) => addContact(me, bad, { name: 'Tamsin Rao' })],
      ['updateContact', (bad) => updateContact(me, bad, { phone: '0000' })],
      ['archiveContact', (bad) => archiveContact(me, bad)],
      ['addNote', (bad) => addNote(me, bad, { kind: 'note', body: 'A note.', happenedOn: '2026-12-01' })],
      ['archiveNote', (bad) => archiveNote(me, bad)],
    ]
    const before = await fingerprint()
    for (const [name, call] of calls) {
      for (const bad of shapes) expect(await call(bad as string), `${name}(${JSON.stringify(bad)?.slice(0, 12)})`).toEqual({ ok: false, error: 'That was not found.' })
    }
    expect(await fingerprint()).toBe(before)
  })
})
