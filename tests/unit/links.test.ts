// lib/links.ts on the test world: Working-file links, who may add and archive, and the targets that must stay on
// their own Project.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { World } from './helpers/world'

// lib/links.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const { useTempDb, put } = await import('./helpers/tempdb')
const temp = useTempDb('ddesk_ulinks')
const lk = await import('@/lib/links')
const { get, newId } = await import('@/lib/db')
const { makeWorld } = await import('./helpers/world')

const DENIED = { ok: false, error: 'You cannot do that.' }
const MISSING = { ok: false, error: 'That was not found.' }
const BAD_URL = { ok: false, error: 'Paste a full web address, starting with https://.' }
let w: World

beforeAll(async () => {
  w = await makeWorld()
})
afterAll(async () => {
  await temp.done()
})

const FIGMA = 'https://www.figma.com/file/abc'

describe('adding', () => {
  it('refuses anything that is not a web address', async () => {
    for (const url of ['javascript:alert(1)', 'ftp://x', 'figma.com/file/abc', 'data:text/html,hi', 'https://', '']) {
      expect(await lk.addLink(w.memberA, { projectId: w.A.id, label: 'Bad', url }), url).toEqual(BAD_URL)
    }
  })

  it('saves a Figma link for a Member on the Project, and lists it', async () => {
    const made = await lk.addLink(w.memberA, { projectId: w.A.id, label: 'Logo in Figma', url: FIGMA, deliverableId: w.A.deliverable, workstreamId: w.A.workstream, taskId: w.A.task })
    expect(made.ok).toBe(true)
    const saved = await get<{ url: string; kind: string; added_by: string; deliverable_id: string }>('SELECT * FROM links WHERE id = ?', (made as { data: { id: string } }).data.id)
    expect(saved).toMatchObject({ url: FIGMA, kind: 'working', added_by: w.memberA.id, deliverable_id: w.A.deliverable })
    expect((await lk.listLinks(w.memberA, { projectId: w.A.id })).map((l) => l.label)).toEqual(['Logo in Figma'])
    expect((await lk.listLinks(w.memberA, { deliverableId: w.A.deliverable })).length).toBe(1)
    expect((await lk.listLinks(w.memberA, { taskId: w.A.task })).length).toBe(1)
    expect((await lk.listLinks(w.memberA, { taskId: w.B.task })).length).toBe(0)
  })

  it('answers not found for a Project the Member is not on, and for people who cannot see it', async () => {
    expect(await lk.addLink(w.memberA, { projectId: w.B.id, label: 'Logo in Figma', url: FIGMA })).toEqual(MISSING)
    expect(await lk.addLink(w.outsider, { projectId: w.A.id, label: 'x', url: FIGMA })).toEqual(MISSING)
    expect(await lk.addLink(w.clientLevel, { projectId: w.A.id, label: 'x', url: FIGMA })).toEqual(MISSING)
    expect(await lk.addLink(w.manager, { projectId: 'nope', label: 'x', url: FIGMA })).toEqual(MISSING)
  })

  it('checks the label, the kind, and that every target belongs to that Project', async () => {
    expect((await lk.addLink(w.manager, { projectId: w.A.id, label: '  ', url: FIGMA })).ok).toBe(false)
    expect(await lk.addLink(w.manager, { projectId: w.A.id, label: 'x'.repeat(121), url: FIGMA })).toEqual({ ok: false, error: 'Give the link a label of 1 to 120 characters.' })
    expect((await lk.addLink(w.manager, { projectId: w.A.id, label: 'x'.repeat(120), url: FIGMA, kind: 'reference' })).ok).toBe(true)
    expect(await lk.addLink(w.manager, { projectId: w.A.id, label: 'x', url: FIGMA, deliverableId: w.B.deliverable })).toEqual(MISSING)
    expect(await lk.addLink(w.manager, { projectId: w.A.id, label: 'x', url: FIGMA, workstreamId: w.B.workstream })).toEqual(MISSING)
    expect(await lk.addLink(w.manager, { projectId: w.A.id, label: 'x', url: FIGMA, taskId: w.B.task })).toEqual(MISSING)
    expect(await lk.addLink(w.manager, { projectId: w.A.id, label: 'x', url: FIGMA, taskId: 'nope' })).toEqual(MISSING)
    expect((await lk.addLink(w.memberB, { projectId: w.B.id, label: 'x', url: FIGMA, deliverableId: w.B.deliverable })).ok).toBe(true)
  })

  it('refuses a Deliverable named with a Workstream it is not in, though both are on the Project', async () => {
    // A second Workstream on Project A, of another Category than its first.
    const first = await get<{ category: string }>('SELECT category FROM workstreams WHERE id = ?', w.A.workstream)
    const other = await put('workstreams', {
      id: newId(), project_id: w.A.id, category: first?.category === 'website' ? 'branding' : 'website', kind: 'fixed', lead_id: w.manager.id,
      start_on: '2026-11-02', created_at: '2026-11-02T04:30:00.000Z',
    })
    const count = async () => Number((await get<{ n: number }>('SELECT count(*)::int AS n FROM links WHERE project_id = ?', w.A.id))?.n)
    const before = await count()
    expect(await lk.addLink(w.manager, { projectId: w.A.id, label: 'x', url: FIGMA, workstreamId: other, deliverableId: w.A.deliverable })).toEqual(MISSING)
    expect(await count()).toBe(before)
    // With its own Workstream, or with none named, the same Deliverable is accepted.
    expect((await lk.addLink(w.manager, { projectId: w.A.id, label: 'x', url: FIGMA, workstreamId: w.A.workstream, deliverableId: w.A.deliverable })).ok).toBe(true)
    expect((await lk.addLink(w.manager, { projectId: w.A.id, label: 'x', url: FIGMA, deliverableId: w.A.deliverable })).ok).toBe(true)
    expect((await lk.addLink(w.manager, { projectId: w.A.id, label: 'x', url: FIGMA, workstreamId: other })).ok).toBe(true)
  })
})

describe('archiving', () => {
  it("lets a Member archive their own link and not the Manager's", async () => {
    const mine = await lk.addLink(w.memberA, { projectId: w.A.id, label: 'Mine', url: FIGMA })
    const theirs = await lk.addLink(w.manager, { projectId: w.A.id, label: "Manager's", url: 'https://drive.google.com/x' })
    if (!mine.ok || !theirs.ok) throw new Error('setup')
    expect(await lk.archiveLink(w.memberA, theirs.data.id)).toEqual(DENIED)
    expect(await lk.archiveLink(w.memberA, mine.data.id)).toEqual({ ok: true, data: null })
    expect((await lk.listLinks(w.memberA, { projectId: w.A.id })).map((l) => l.id)).not.toContain(mine.data.id)
    expect(await get('SELECT archived_at FROM links WHERE id = ?', mine.data.id)).toMatchObject({ archived_at: expect.any(String) })
    expect(await lk.archiveLink(w.manager, theirs.data.id)).toEqual({ ok: true, data: null })
  })

  it('answers not found for a link on a Project the person cannot see', async () => {
    const other = await lk.addLink(w.memberB, { projectId: w.B.id, label: 'B only', url: FIGMA })
    if (!other.ok) throw new Error('setup')
    expect(await lk.archiveLink(w.memberA, other.data.id)).toEqual(MISSING)
    expect(await lk.archiveLink(w.manager, 'nope')).toEqual(MISSING)
    expect((await lk.listLinks(w.memberA)).every((l) => l.project_id === w.A.id)).toBe(true)
    expect(await lk.listLinks(w.outsider)).toEqual([])
  })
})

describe('wrong-shaped arguments', () => {
  it('answers not found, and throws nothing, for an id or an input that is not what it should be', async () => {
    // What a tampered call to a server action can send (none at all arrives as undefined).
    const ids: unknown[] = [undefined, null, 5, {}, [], 'x'.repeat(5000)]
    const inputs: unknown[] = [undefined, 'text', null, [], { projectId: 5, label: 'x', url: FIGMA }]
    for (const bad of ids) expect(await lk.archiveLink(w.manager, bad as string), `archiveLink(${JSON.stringify(bad)?.slice(0, 12)})`).toEqual(MISSING)
    for (const bad of inputs) expect(await lk.addLink(w.manager, bad as never), `addLink(${JSON.stringify(bad)?.slice(0, 20)})`).toEqual(MISSING)
  })
})
