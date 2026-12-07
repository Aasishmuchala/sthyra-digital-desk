import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'

const tmp = useTempDb('ddesk_unotify')
const T = '2026-12-07T09:00:00.000Z'

type Db = typeof import('@/lib/db')
type Events = typeof import('@/lib/notify/events')
let db: Db
let ev: Events

const user = (id: string, level: string, active = 1) =>
  put('users', { id, email: `${id}@example.com`, name: id.toUpperCase(), level, password_hash: 'x', active, created_at: T })

const notices = (userId: string) => db.all<{ kind: string; title: string; body: string; href: string }>('SELECT kind, title, body, href FROM notices WHERE user_id = ? ORDER BY at', userId)
const outbox = () => db.all<{ kind: string; status: string; to_email: string; subject: string }>('SELECT kind, status, to_email, subject FROM outbox ORDER BY at')

beforeAll(async () => {
  db = await import('@/lib/db')
  ev = await import('@/lib/notify/events')
  await user('adm', 'admin')
  await user('adm2', 'admin', 0)
  await user('mgr', 'manager')
  await user('mem', 'member')
  await user('gone', 'member', 0)
  await put('clients', { id: 'c1', name: 'Kaveri Estates', created_at: T })
  await put('enquiries', { id: 'e1', client_id: 'c1', title: 'Launch', received_on: '2026-11-01', created_at: T })
  await put('enquiries', { id: 'e2', client_id: 'c1', title: 'Other', received_on: '2026-11-01', created_at: T })
  await put('projects', { id: 'p1', client_id: 'c1', enquiry_id: 'e1', code: 'SD-26-001', name: 'Kaveri Launch', owner_id: 'mgr', created_at: T })
  await put('projects', { id: 'p2', client_id: 'c1', enquiry_id: 'e2', code: 'SD-26-002', name: 'Ownerless', created_at: T })
  await put('workstreams', { id: 'w1', project_id: 'p1', category: 'website', kind: 'fixed', blocked_at: T, blocked_reason: 'Waiting for the logo', created_at: T })
  await put('workstreams', { id: 'w2', project_id: 'p2', category: 'branding', kind: 'fixed', created_at: T })
  await put('deliverables', { id: 'd1', workstream_id: 'w1', name: 'Home page', created_at: T })
  await put('deliverables', { id: 'd2', workstream_id: 'w2', name: 'Logo', created_at: T })
  await put('tasks', { id: 't1', project_id: 'p1', workstream_id: 'w1', title: 'Draft copy', assignee_id: 'mem', reviewer_id: 'mgr', created_by: 'mgr', due_on: '2026-11-12', created_at: T })
  await put('tasks', { id: 't2', project_id: 'p1', workstream_id: 'w1', title: 'Nobody', assignee_id: 'mem', created_at: T })
  await put('tasks', { id: 't3', project_id: 'p1', workstream_id: 'w1', title: 'Gone', assignee_id: 'gone', created_at: T })
})
afterAll(() => tmp.done())

describe('notify events', () => {
  it('taskAssigned writes a notice and a held email', async () => {
    await ev.taskAssigned('t1', 'mgr')
    const n = await notices('mem')
    expect(n).toHaveLength(1)
    expect(n[0]).toMatchObject({ kind: 'task-assigned', title: 'New task: Draft copy', href: '/tasks?t=t1', body: 'MGR gave you a task on Kaveri Launch, due 12 Nov 2026.' })
    const o = await outbox()
    expect(o).toHaveLength(1)
    expect(o[0]).toMatchObject({ kind: 'task-assigned', status: 'held', to_email: 'mem@example.com' })
  })

  it('taskAssigned words it without a giver or a date', async () => {
    await ev.taskAssigned('t2')
    expect((await notices('mem')).at(-1)?.body).toBe('You have a task on Kaveri Launch.')
  })

  it('writes nothing when assigned to oneself or to an inactive person', async () => {
    const before = (await outbox()).length
    await ev.taskAssigned('t1', 'mem')
    await ev.taskAssigned('t3', 'mgr')
    expect(await notices('gone')).toHaveLength(0)
    expect(await notices('mem')).toHaveLength(2)
    expect(await outbox()).toHaveLength(before)
  })

  it('addedToProject writes a notice and no email', async () => {
    const before = (await outbox()).length
    await ev.addedToProject('p1', 'mem', 'adm')
    const n = (await notices('mem')).at(-1)
    expect(n).toMatchObject({ kind: 'project-added', title: 'You are on Kaveri Launch', body: 'ADM added you to SD-26-001.', href: '/projects/SD-26-001' })
    expect(await outbox()).toHaveLength(before)
  })

  it('taskCommented tells the assignee and creator, not the commenter', async () => {
    await ev.taskCommented('t1', 'mem')
    expect((await notices('mgr')).filter((x) => x.kind === 'task-comment')).toHaveLength(1)
    expect((await notices('mem')).filter((x) => x.kind === 'task-comment')).toHaveLength(0)
  })

  it('taskForReview tells the reviewer unless they moved it', async () => {
    await ev.taskForReview('t1', 'mgr')
    expect((await notices('mgr')).filter((x) => x.kind === 'task-review')).toHaveLength(0)
    await ev.taskForReview('t1', 'mem')
    const n = (await notices('mgr')).filter((x) => x.kind === 'task-review')
    expect(n).toHaveLength(1)
    expect(n[0]).toMatchObject({ title: 'Ready for review: Draft copy', href: '/tasks?t=t1' })
  })

  it('deliverableForReview goes to the owner, else to active Admins, never to the sender', async () => {
    await ev.deliverableForReview('d1', 'mem')
    const o = (await notices('mgr')).filter((x) => x.kind === 'deliverable-review')
    expect(o).toHaveLength(1)
    expect(o[0]).toMatchObject({ title: 'Ready for internal review: Home page', href: '/projects/SD-26-001?d=d1' })
    expect((await notices('adm')).filter((x) => x.kind === 'deliverable-review')).toHaveLength(0)
    await ev.deliverableForReview('d2', 'mem')
    expect((await notices('adm')).filter((x) => x.kind === 'deliverable-review')).toHaveLength(1)
    expect(await notices('adm2')).toHaveLength(0)
    await ev.deliverableForReview('d2', 'adm')
    expect((await notices('adm')).filter((x) => x.kind === 'deliverable-review')).toHaveLength(1)
  })

  it('workstreamBlocked tells the owner and Admins, minus the sender', async () => {
    await ev.workstreamBlocked('w1', 'mgr')
    expect((await notices('mgr')).filter((x) => x.kind === 'workstream-blocked')).toHaveLength(0)
    const a = (await notices('adm')).filter((x) => x.kind === 'workstream-blocked')
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ title: 'Blocked: Website on Kaveri Launch', body: 'Waiting for the logo', href: '/projects/SD-26-001' })
  })

  it('loginCreated queues an invite email', async () => {
    await ev.loginCreated('mem', '/reset/abc')
    const o = (await outbox()).filter((x) => x.kind === 'invite')
    expect(o).toHaveLength(1)
    expect(o[0].subject).toBe('Your login to the Sthyra Digital desk')
    const row = await db.get<{ text: string }>("SELECT text FROM outbox WHERE kind = 'invite'")
    expect(row?.text).toContain('You now have a login to the Sthyra Digital desk, where you will find your projects and tasks.')
  })

  it('never throws on an unknown id', async () => {
    await expect(ev.taskAssigned('nope', 'mgr')).resolves.toBeUndefined()
    await expect(ev.workstreamBlocked('nope', 'mgr')).resolves.toBeUndefined()
  })
})
