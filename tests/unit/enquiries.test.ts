// lib/enquiries.ts on the test world: reads, creating and changing Enquiries, stage moves, Lost, and the Won step that
// makes a Project with its Workstreams in one transaction (or leaves nothing behind).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'
import type { World } from './helpers/world'

// lib/enquiries.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_uenquiries')
const en = await import('@/lib/enquiries')
const money = await import('@/lib/money')
const { all, get, run } = await import('@/lib/db')
const { makeWorld, setTemplate } = await import('./helpers/world')

const DENIED = { ok: false, error: 'You cannot do that.' }
const MISSING = { ok: false, error: 'That was not found.' }
let w: World

const empty = { stages: [], tasks: [], deliverables: [], milestones: [] }

beforeAll(async () => {
  w = await makeWorld()
  await setTemplate('website', {
    category: 'website',
    defaultKind: 'fixed',
    stages: [{ name: 'Discovery' }, { name: 'Wireframes' }, { name: 'Design' }, { name: 'Launch' }],
    tasks: [{ stage: 'Discovery', title: 'Kick-off call', due: 'stage:2' }],
    deliverables: [{ name: 'Wireframe set', madeIn: 'Wireframes' }],
    milestones: [{ name: 'Site live', closes: 'Launch' }],
  })
  await setTemplate('social_media', {
    category: 'social_media',
    defaultKind: 'retainer',
    stages: [{ name: 'Plan' }, { name: 'Create' }, { name: 'Publish' }],
    tasks: [{ stage: 'Plan', title: 'Content calendar', due: 'day:3' }],
    deliverables: [{ name: 'Monthly posts', madeIn: 'Create' }],
    milestones: [],
  })
  await setTemplate('branding', { category: 'branding', defaultKind: 'fixed', ...empty })
  await setTemplate('campaigns', { category: 'campaigns', defaultKind: 'fixed', ...empty })
})
afterAll(() => temp.done())

const fresh = async (stage: string = 'new', extra: Record<string, unknown> = {}) => {
  const made = await en.createEnquiry(w.manager, { clientId: w.client, title: `Test ${Math.random()}`, categories: ['website'], ...extra })
  if (!made.ok) throw new Error(made.error)
  if (stage !== 'new') await run('UPDATE enquiries SET stage = ? WHERE id = ?', stage, made.data.id)
  return made.data.id
}
const row = (id: string) => get<Record<string, unknown>>('SELECT stage, decided_on, lost_reason, proposal_sent_on, archived_at FROM enquiries WHERE id = ?', id)

describe('reads', () => {
  it('lists with Categories, owner, Client and Project code; no amount', async () => {
    const rows = await en.listEnquiries(w.manager)
    const won = rows.find((r) => r.id === w.enquiries.wonA)!
    expect(won).toMatchObject({ client_name: 'Kaveri Estates', stage: 'won', owner_name: 'Meera Manager', project_code: 'SD-26-001' })
    expect(rows.find((r) => r.id === w.enquiries.open)!.project_code).toBeNull()
    expect(rows.find((r) => r.id === w.enquiries.open)!.project_name).toBeNull()
    expect(won.project_name).toBeTruthy()
    for (const r of rows) expect(r).toHaveProperty('source')
    for (const r of rows) expect(r).toHaveProperty('description')
    for (const r of rows) expect(JSON.stringify(r)).not.toMatch(/expected|agreed|amount/)
    expect((await en.listEnquiries(w.manager, { stage: 'proposal_sent', q: 'GARDENS' })).map((r) => r.id)).toEqual([w.enquiries.open])
    expect(await en.listEnquiries(w.manager, { clientId: 'nobody' })).toEqual([])
    expect(await en.listEnquiries(w.manager, { archived: true })).toEqual([])
  })
  it('detail carries no amount; money comes from lib/money.ts', async () => {
    const d = await en.enquiryDetail(w.manager, w.enquiries.open)
    expect(d).toMatchObject({ title: 'Launch campaign for Kaveri Gardens', contact_name: 'Priya Kaveri', project_code: null, project_name: null })
    expect(d).toHaveProperty('contact_title')
    expect(Object.keys(d!).filter((k) => /value|monthly|amount/.test(k))).toEqual([])
    expect((await money.expectedValues(w.manager, [w.enquiries.open])).get(w.enquiries.open)).toEqual({ amount: 3640000, monthly: false })
    expect(await en.enquiryDetail(w.manager, 'nope')).toBeNull()
  })
})

describe('createEnquiry and updateEnquiry', () => {
  it('needs a Category, a Contact of that Client, and sets the Expected value through money', async () => {
    expect(await en.createEnquiry(w.manager, { clientId: w.client, title: 'x', categories: [] })).toEqual({ ok: false, error: 'Choose at least one category.' })
    expect(await en.createEnquiry(w.manager, { clientId: w.client, title: 'x' } as never)).toEqual({ ok: false, error: 'Choose at least one category.' })
    const other = await get<{ id: string }>('SELECT id FROM clients LIMIT 1')
    expect(other).toBeTruthy()
    expect((await en.createEnquiry(w.manager, { clientId: w.client, title: 'x', categories: ['website'], contactId: 'stranger' })).ok).toBe(false)
    const made = await en.createEnquiry(w.manager, {
      clientId: w.client, title: 'Retainer talks', categories: ['social_media', 'website'], expectedValue: 120000, expectedMonthly: true,
      contactId: w.contacts[1], ownerId: w.manager.id, receivedOn: '2026-12-01',
    })
    if (!made.ok) throw new Error(made.error)
    expect(await get("SELECT client_id, subject_type, kind, detail FROM activity WHERE what = 'Added an enquiry' AND subject_id = ?", made.data.id)).toEqual({
      client_id: w.client, subject_type: 'enquiry', kind: 'other', detail: 'Retainer talks',
    })
    const d = await en.enquiryDetail(w.manager, made.data.id)
    expect(d).toMatchObject({ stage: 'new', received_on: '2026-12-01', contact_name: 'Rahul Iyer' })
    expect(d!.categories).toEqual(['website', 'social_media'])
    expect((await money.expectedValues(w.admin, [made.data.id])).get(made.data.id)).toEqual({ amount: 120000, monthly: true })
  })
  it('updates fields, Categories and the Expected value', async () => {
    const id = await fresh('new', { expectedValue: 500000 })
    expect(await en.updateEnquiry(w.manager, id, { title: 'Renamed', categories: ['branding'], expectedValue: 700000 })).toEqual({ ok: true, data: { id } })
    expect(await en.enquiryDetail(w.manager, id)).toMatchObject({ title: 'Renamed', categories: ['branding'] })
    expect((await money.expectedValues(w.manager, [id])).get(id)).toEqual({ amount: 700000, monthly: false })
    await en.updateEnquiry(w.manager, id, { expectedMonthly: true })
    expect((await money.expectedValues(w.manager, [id])).get(id)).toEqual({ amount: 700000, monthly: true })
    expect(await en.updateEnquiry(w.manager, id, { categories: [] })).toEqual({ ok: false, error: 'Choose at least one category.' })
    expect(await en.updateEnquiry(w.manager, w.enquiries.wonA, { title: 'No' })).toEqual({ ok: false, error: 'A won enquiry cannot be changed.' })
    expect(await en.updateEnquiry(w.manager, 'nope', { title: 'No' })).toEqual(MISSING)
  })
})

describe('stages', () => {
  it('moves freely among the three open stages and sets proposal_sent_on once', async () => {
    const id = await fresh()
    await en.setEnquiryStage(w.manager, id, 'proposal_sent')
    const first = (await row(id))!.proposal_sent_on
    expect(first).toBeTruthy()
    expect(await en.setEnquiryStage(w.manager, id, 'discovery')).toEqual({ ok: true, data: { id } })
    await en.setEnquiryStage(w.manager, id, 'proposal_sent')
    expect((await row(id))!.proposal_sent_on).toBe(first)
    const logged = await all('SELECT what FROM activity WHERE subject_type = ? AND subject_id = ? AND kind = ?', 'enquiry', id, 'stage')
    expect(logged).toHaveLength(3)
  })
  it('refuses won and lost here, and a Won one', async () => {
    const id = await fresh()
    expect(await en.setEnquiryStage(w.manager, id, 'won')).toEqual({ ok: false, error: 'Use "Mark as Won" to create the project.' })
    expect(await en.setEnquiryStage(w.manager, id, 'lost')).toEqual({ ok: false, error: 'Give a reason with "Mark as Lost".' })
    expect(await en.setEnquiryStage(w.manager, w.enquiries.wonA, 'new')).toEqual({ ok: false, error: 'A won enquiry cannot be changed.' })
  })
  it('Lost needs a reason; back to Discovery clears it', async () => {
    const id = await fresh()
    expect(await en.loseEnquiry(w.manager, id, 'ab', '2026-12-05')).toEqual({ ok: false, error: 'Give a reason of 3 to 500 characters.' })
    expect(await en.loseEnquiry(w.manager, id, 'x'.repeat(501), '2026-12-05')).toMatchObject({ ok: false })
    expect((await row(id))!.stage).toBe('new')
    expect((await en.loseEnquiry(w.manager, id, 'Budget cut', '2026-12-05')).ok).toBe(true)
    expect(await row(id)).toMatchObject({ stage: 'lost', decided_on: '2026-12-05', lost_reason: 'Budget cut' })
    expect(await en.loseEnquiry(w.manager, id, 'Again', '2026-12-06')).toEqual({ ok: false, error: 'This enquiry is already closed.' })
    expect((await en.setEnquiryStage(w.manager, id, 'discovery')).ok).toBe(true)
    expect(await row(id)).toMatchObject({ stage: 'discovery', decided_on: null, lost_reason: null })
  })
})

describe('winEnquiry', () => {
  it('makes the Project, value and Workstreams; a second try is closed', async () => {
    const input: Parameters<typeof en.winEnquiry>[2] = {
      projectName: 'Clinic site',
      workstreams: [{ category: 'website', kind: 'fixed' }, { category: 'social_media', kind: 'retainer' }],
    }
    const won = await en.winEnquiry(w.manager, w.enquiries.open, input, '2026-12-10')
    expect(won.ok && won.data.code).toBe('SD-26-003')
    if (!won.ok) return
    expect(await row(w.enquiries.open)).toMatchObject({ stage: 'won', decided_on: '2026-12-10' })
    expect((await money.agreedValues(w.manager, [won.data.projectId])).get(won.data.projectId)).toEqual({ amount: 3640000, monthly: false })
    const streams = await all<{ id: string; category: string }>('SELECT id, category FROM workstreams WHERE project_id = ? ORDER BY sort', won.data.projectId)
    expect(streams.map((s) => s.category)).toEqual(['website', 'social_media'])
    const names = async (id: string) => (await all<{ name: string }>('SELECT name FROM workstream_stages WHERE workstream_id = ? ORDER BY sort', id)).map((s) => s.name)
    expect(await names(streams[0].id)).toEqual(['Discovery', 'Wireframes', 'Design', 'Launch'])
    const cycles = await all<{ month: string }>('SELECT month FROM cycles WHERE workstream_id = ?', streams[1].id)
    expect(cycles.map((c) => c.month)).toEqual(['2026-12'])
    const kinds = (await all<{ kind: string }>("SELECT DISTINCT kind FROM activity WHERE subject_id IN (?, ?) OR project_id = ?", w.enquiries.open, won.data.projectId, won.data.projectId)).map((r) => r.kind)
    expect(kinds).toEqual(expect.arrayContaining(['stage', 'value']))
    expect(await en.winEnquiry(w.manager, w.enquiries.open, input, '2026-12-11')).toEqual({ ok: false, error: 'This enquiry is already closed.' })
    expect((await en.enquiryDetail(w.manager, w.enquiries.open))!.project_code).toBe('SD-26-003')
  })
  it('a Start date in an earlier month: every Workstream still dates from that day, and the Retainer\'s first Cycle is that month', async () => {
    const id = await fresh('proposal_sent')
    const won = await en.winEnquiry(w.manager, id, {
      projectName: 'Started last month', startOn: '2026-11-16',
      workstreams: [{ category: 'website', kind: 'fixed' }, { category: 'social_media', kind: 'retainer' }],
    }, '2026-12-10')
    if (!won.ok) throw new Error(won.error)
    const streams = await all<{ id: string; category: string; start_on: string }>('SELECT id, category, start_on FROM workstreams WHERE project_id = ? ORDER BY sort', won.data.projectId)
    expect(streams.map((s) => [s.category, s.start_on])).toEqual([['website', '2026-11-16'], ['social_media', '2026-11-16']])
    expect(await get('SELECT started_on FROM workstream_stages WHERE workstream_id = ? ORDER BY sort LIMIT 1', streams[0].id)).toEqual({ started_on: '2026-11-16' })
    expect(await get("SELECT due_on FROM tasks WHERE workstream_id = ? AND title = 'Kick-off call'", streams[0].id)).toEqual({ due_on: '2026-11-17' })
    expect(await all('SELECT month FROM cycles WHERE workstream_id = ?', streams[1].id)).toEqual([{ month: '2026-11' }])
    expect(await get("SELECT due_on FROM tasks WHERE workstream_id = ? AND title = 'Content calendar'", streams[1].id)).toEqual({ due_on: '2026-11-16' })
  })
  it('an explicit Agreed value replaces the Expected value; without one the Expected carries with its marker', async () => {
    const a = await fresh('discovery', { expectedValue: 90000, expectedMonthly: true })
    const wa = await en.winEnquiry(w.manager, a, { projectName: 'Monthly social', workstreams: [{ category: 'campaigns' }] }, '2026-12-12')
    if (!wa.ok) throw new Error(wa.error)
    expect((await money.agreedValues(w.manager, [wa.data.projectId])).get(wa.data.projectId)).toEqual({ amount: 90000, monthly: true })
    const b = await fresh('new', { expectedValue: 90000 })
    const wb = await en.winEnquiry(w.admin, b, { projectName: 'Agreed more', agreedValue: 120000, agreedMonthly: false, workstreams: [{ category: 'branding', kind: 'fixed' }] }, '2026-12-12')
    if (!wb.ok) throw new Error(wb.error)
    expect((await money.agreedValues(w.manager, [wb.data.projectId])).get(wb.data.projectId)).toEqual({ amount: 120000, monthly: false })
  })
  it('gives the Project an owner: the one chosen, else the Enquiry\'s owner, else whoever marked it Won', async () => {
    const owner = async (projectId: string) => (await get<{ owner_id: string | null }>('SELECT owner_id FROM projects WHERE id = ?', projectId))!.owner_id
    const win = async (who: typeof w.manager, id: string, extra: Record<string, unknown> = {}) => {
      const won = await en.winEnquiry(who, id, { projectName: `Owned ${Math.random()}`, workstreams: [{ category: 'website' }], ...extra }, '2026-12-13')
      if (!won.ok) throw new Error(won.error)
      return won.data.projectId
    }
    // The Enquiry's owner, when nobody is chosen.
    const fromEnquiry = await win(w.manager, await fresh('new', { ownerId: w.admin.id }))
    expect(await owner(fromEnquiry)).toBe(w.admin.id)
    // The one chosen wins over the Enquiry's owner.
    expect(await owner(await win(w.manager, await fresh('new', { ownerId: w.admin.id }), { ownerId: w.manager.id }))).toBe(w.manager.id)
    // An Enquiry with no owner, or one whose owner no longer works here: whoever marked it Won.
    expect(await owner(await win(w.admin, await fresh('new')))).toBe(w.admin.id)
    const left = await fresh('new')
    await run('UPDATE enquiries SET owner_id = ? WHERE id = ?', w.inactive.id, left)
    expect(await owner(await win(w.manager, left))).toBe(w.manager.id)
    // The owner is on the Project.
    expect(await get('SELECT 1 AS one FROM project_members WHERE project_id = ? AND user_id = ?', fromEnquiry, w.admin.id)).toBeTruthy()
  })
  it('a repeated Category, a failing Workstream or no Workstream leaves the Enquiry open and no Project', async () => {
    const id = await fresh('proposal_sent', { expectedValue: 100000 })
    const projects = async () => (await get<{ n: number }>('SELECT count(*)::int AS n FROM projects'))!.n
    const before = await projects()
    const log = async () => (await get<{ n: number }>('SELECT count(*)::int AS n FROM activity'))!.n
    const logged = await log()
    const dup = await en.winEnquiry(w.manager, id, { projectName: 'Dup', workstreams: [{ category: 'website' }, { category: 'website' }] }, '2026-12-13')
    expect(dup.ok).toBe(false)
    expect((await en.winEnquiry(w.manager, id, { projectName: 'None', workstreams: [] }, '2026-12-13')).ok).toBe(false)
    // The safety net: createProject refuses an inactive owner after the Enquiry was marked Won; that is thrown and undone.
    const late = await en.winEnquiry(w.manager, id, { projectName: 'Late', ownerId: w.inactive.id, workstreams: [{ category: 'website' }] }, '2026-12-13')
    expect(late).toEqual({ ok: false, error: 'Choose an active Admin, Manager or Member as the owner.' })
    expect(await row(id)).toMatchObject({ stage: 'proposal_sent', decided_on: null })
    expect(await projects()).toBe(before)
    expect(await log()).toBe(logged)
    expect((await money.agreedValues(w.manager, [])).size).toBe(0)
    expect(await en.winEnquiry(w.manager, 'nope', { projectName: 'x', workstreams: [{ category: 'website' }] })).toEqual(MISSING)
    const lost = await fresh()
    await en.loseEnquiry(w.manager, lost, 'No budget', '2026-12-01')
    expect(await en.winEnquiry(w.manager, lost, { projectName: 'x', workstreams: [{ category: 'website' }] })).toEqual({ ok: false, error: 'This enquiry is already closed.' })
  })
})

describe('archive and restore', () => {
  it('archives and restores an open one; a Won one points to the project', async () => {
    const id = await fresh()
    expect((await en.archiveEnquiry(w.manager, id)).ok).toBe(true)
    expect((await en.listEnquiries(w.manager)).some((r) => r.id === id)).toBe(false)
    expect((await en.listEnquiries(w.manager, { archived: true })).some((r) => r.id === id)).toBe(true)
    expect(await en.setEnquiryStage(w.manager, id, 'discovery')).toEqual({ ok: false, error: 'Restore the enquiry first.' })
    expect((await en.restoreEnquiry(w.manager, id)).ok).toBe(true)
    expect((await row(id))!.archived_at).toBeNull()
    expect(await en.archiveEnquiry(w.manager, w.enquiries.wonA)).toEqual({ ok: false, error: 'Archive the project instead.' })
  })
})

describe('a Member sees and does nothing', () => {
  it('reads answer empty and every operation is refused', async () => {
    const id = w.enquiries.open
    const stageBefore = await row(id)
    expect(await en.listEnquiries(w.memberA)).toEqual([])
    expect(await en.enquiryDetail(w.memberA, id)).toBeNull()
    const calls = [
      () => en.createEnquiry(w.memberA, { clientId: w.client, title: 'x', categories: ['website'] }),
      () => en.updateEnquiry(w.memberA, id, { title: 'x' }),
      () => en.setEnquiryStage(w.memberA, id, 'discovery'),
      () => en.loseEnquiry(w.memberA, id, 'because', '2026-12-01'),
      () => en.winEnquiry(w.memberA, id, { projectName: 'x', workstreams: [{ category: 'website' }] }),
      () => en.archiveEnquiry(w.memberA, id),
      () => en.restoreEnquiry(w.memberA, id),
    ]
    for (const call of calls) expect(await call()).toEqual(DENIED)
    expect(await row(id)).toEqual(stageBefore)
    expect(await en.listEnquiries(w.clientLevel)).toEqual([])
  })
})

describe('wrong-shaped arguments', () => {
  it('answers not found, and throws nothing, for an id that is not a string', async () => {
    // What a tampered call to a server action can send where an id belongs (none at all arrives as undefined).
    const shapes: unknown[] = [undefined, null, 5, {}, [], 'x'.repeat(5000)]
    const me = w.manager
    const calls: [string, (bad: string) => Promise<unknown>][] = [
      ['updateEnquiry', (bad) => en.updateEnquiry(me, bad, { title: 'Renamed' })],
      ['setEnquiryStage', (bad) => en.setEnquiryStage(me, bad, 'discovery')],
      ['loseEnquiry', (bad) => en.loseEnquiry(me, bad, 'The budget went elsewhere.')],
      ['winEnquiry', (bad) => en.winEnquiry(me, bad, { projectName: 'A project', workstreams: [{ category: 'website' }], ownerId: w.manager.id })],
      ['archiveEnquiry', (bad) => en.archiveEnquiry(me, bad)],
      ['restoreEnquiry', (bad) => en.restoreEnquiry(me, bad)],
    ]
    for (const [name, call] of calls) {
      for (const bad of shapes) expect(await call(bad as string), `${name}(${JSON.stringify(bad)?.slice(0, 12)})`).toEqual(MISSING)
    }
    for (const bad of [undefined, 'text', null, []]) expect((await en.createEnquiry(me, bad as never)).ok, `createEnquiry(${JSON.stringify(bad)})`).toBe(false)
  })
})
