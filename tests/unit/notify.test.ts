import { createServer, type Server, type Socket } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'

// No email leaves the test: the transport only notes who each one was for. One test switches to the real nodemailer,
// pointed at a local listener that never answers.
const sentTo = vi.hoisted(() => [] as string[])
const realMail = vi.hoisted(() => ({ on: false }))
vi.mock('nodemailer', async (importOriginal) => {
  const real = ((await importOriginal()) as { default: { createTransport: (...a: unknown[]) => unknown } }).default
  const fake = { sendMail: async (m: { to: string | { address: string } }) => void sentTo.push(typeof m.to === 'string' ? m.to : m.to.address) }
  return { default: { createTransport: (...a: unknown[]) => (realMail.on ? real.createTransport(...a) : fake) } }
})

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
  // A Member is told about a Project only while they are on it.
  await put('project_members', { project_id: 'p1', user_id: 'mem', added_at: T })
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

  it('loginCreated tells someone who has signed in before that it is a new link, not a new login', async () => {
    await db.run('UPDATE users SET last_sign_in_at = ? WHERE id = ?', T, 'mgr')
    await ev.loginCreated('mgr', '/reset/def')
    const o = (await outbox()).filter((x) => x.kind === 'invite' && x.to_email === 'mgr@example.com')
    expect(o).toHaveLength(1)
    expect(o[0].subject).toBe('A new link to choose your password for the Sthyra Digital desk')
    const row = await db.get<{ text: string }>("SELECT text FROM outbox WHERE kind = 'invite' AND to_email = 'mgr@example.com'")
    expect(row?.text).toContain('An Admin has sent you a new link to choose your password for the Sthyra Digital desk. Your old password no longer works.')
    expect(row?.text).toContain('You sign in with this address, mgr@example.com. The link below works once, for 7 days.')
    expect(row?.text).not.toContain('You now have a login')
    expect(row?.text).toContain('/reset/def')
    await db.run('UPDATE users SET last_sign_in_at = NULL WHERE id = ?', 'mgr')
  })

  it('never throws on an unknown id', async () => {
    await expect(ev.taskAssigned('nope', 'mgr')).resolves.toBeUndefined()
    await expect(ev.workstreamBlocked('nope', 'mgr')).resolves.toBeUndefined()
  })
})

describe('a notice about a Project goes only to people who may see that Project', () => {
  type World = import('./helpers/world').World
  let w: World
  let tk: typeof import('@/lib/tasks')
  let pr: typeof import('@/lib/projects')
  const kindFor = async (userId: string, kind: string) => (await notices(userId)).filter((x) => x.kind === kind).length

  beforeAll(async () => {
    // The test world's Projects take the codes SD-26-001 and SD-26-002, and its Client the name Kaveri Estates (a live
    // Client's name is unique): the rows above step aside.
    await db.run("UPDATE projects SET code = replace(code, 'SD-26-', 'SD-25-')")
    await db.run("UPDATE clients SET name = 'Kaveri Estates (earlier)' WHERE id = 'c1'")
    w = await (await import('./helpers/world')).makeWorld()
    tk = await import('@/lib/tasks')
    pr = await import('@/lib/projects')
  })

  it('a Member taken off the Project hears nothing of a comment on a task they made', async () => {
    const made = await tk.createTask(w.memberA, { workstreamId: w.A.workstream, title: 'My own sketch', assigneeId: w.memberA.id })
    if (!made.ok) throw new Error(made.error)
    expect(await tk.assignTask(w.manager, made.data.id, w.manager.id)).toEqual({ ok: true, data: null })
    expect(await tk.setTaskState(w.manager, w.A.task, 'done')).toEqual({ ok: true, data: null })
    expect(await pr.removeMember(w.manager, w.A.id, w.memberA.id)).toEqual({ ok: true, data: null })
    expect((await tk.addComment(w.manager, made.data.id, 'x')).ok).toBe(true)
    expect(await kindFor(w.memberA.id, 'task-comment')).toBe(0)
  })

  it('a Member taken off the Project hears nothing of a comment on their Done task', async () => {
    expect(await tk.setTaskState(w.manager, w.B.task, 'done')).toEqual({ ok: true, data: null })
    expect(await pr.removeMember(w.manager, w.B.id, w.memberB.id)).toEqual({ ok: true, data: null })
    expect((await tk.addComment(w.manager, w.B.task, 'x')).ok).toBe(true)
    expect(await kindFor(w.memberB.id, 'task-comment')).toBe(0)
  })

  it('an owner who is a Member not on the Project is not told; the Admins are', async () => {
    expect(await pr.updateProject(w.manager, w.A.id, { owner_id: w.outsider.id })).toEqual({ ok: true, data: null })
    // Not something the operations do (F2 keeps the owner on the Project); made here by hand.
    await db.run('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', w.A.id, w.outsider.id)
    const ws = await import('@/lib/workstreams')
    expect(await ws.blockWorkstream(w.manager, w.A.workstream, 'Waiting for the logo')).toEqual({ ok: true, data: null })
    expect(await kindFor(w.outsider.id, 'workstream-blocked')).toBe(0)
    expect(await kindFor(w.admin.id, 'workstream-blocked')).toBe(1)
    const dl = await import('@/lib/deliverables')
    expect((await dl.setDeliverableState(w.manager, w.A.deliverable, 'internal_review')).ok).toBe(true)
    expect(await kindFor(w.outsider.id, 'deliverable-review')).toBe(0)
    expect(await kindFor(w.admin.id, 'deliverable-review')).toBe(1)
  })
})

describe('nothing is sent to a person whose login is switched off', () => {
  const SET = { SMTP_URL: 'smtp://mail.example.test', MAIL_FROM: 'desk@example.test', DESK_PUBLIC_URL: 'https://desk.example.test' }
  let mail: typeof import('@/lib/notify/mail')
  const letter = (toEmail: string) => ({ toEmail, toName: null, kind: 'task-assigned', subject: 'A task', paragraphs: ['Hello.'], href: '/tasks', linkLabel: 'Open it' })
  const row = (id: string | null) => db.get<{ status: string; last_error: string | null }>('SELECT status, last_error FROM outbox WHERE id = ?', id)

  beforeAll(async () => {
    Object.assign(process.env, SET)
    mail = await import('@/lib/notify/mail')
    await user('later', 'member')
  })
  afterAll(() => {
    for (const k of Object.keys(SET)) delete process.env[k]
  })

  it('flushOutbox marks a waiting email to them failed and sends it to nobody; an address that is nobody’s still goes', async () => {
    const toThem = await mail.queueEmail(letter('later@example.com'))
    const toNobody = await mail.queueEmail(letter('nobody@example.com'))
    expect((await row(toThem))?.status).toBe('queued')
    await db.run("UPDATE users SET active = 0 WHERE id = 'later'")
    await mail.flushOutbox()
    expect(await row(toThem)).toEqual({ status: 'failed', last_error: 'Their login is switched off.' })
    expect((await row(toNobody))?.status).toBe('sent')
    expect(sentTo).toEqual(['nobody@example.com'])
  })

  it('"Send again" refuses an email to them; one to an address that is nobody’s goes back in the queue', async () => {
    const toThem = await mail.queueEmail(letter('later@example.com'))
    const toNobody = await mail.queueEmail(letter('nobody@example.com'))
    await db.run("UPDATE outbox SET status = 'failed' WHERE id IN (?, ?)", toThem, toNobody)
    expect(await mail.requeue(toThem!)).toBe('Their login is switched off.')
    expect((await row(toThem))?.status).toBe('failed')
    expect(await mail.requeue(toNobody!)).toBeNull()
    expect((await row(toNobody))?.status).toBe('queued')
  })
})

describe('an email whose set-password link was taken out is never sent', () => {
  const SET = { SMTP_URL: 'smtp://mail.example.test', MAIL_FROM: 'desk@example.test', DESK_PUBLIC_URL: 'https://desk.example.test' }
  let mail: typeof import('@/lib/notify/mail')
  const invite = { toEmail: 'newcomer@example.com', toName: null, kind: 'invite', subject: 'Your login', paragraphs: ['Hello.'], href: '/reset/AbCdEfGhIjKlMnOpQrStUvWxYz012345', linkLabel: 'Choose your password' }
  const row = (id: string | null) => db.get<{ status: string; last_error: string | null; text: string }>('SELECT status, last_error, text FROM outbox WHERE id = ?', id)

  beforeAll(async () => {
    Object.assign(process.env, SET)
    mail = await import('@/lib/notify/mail')
  })
  afterAll(() => {
    for (const k of Object.keys(SET)) delete process.env[k]
  })

  it('"Send again" refuses it and says to send a new link; it stays as it was', async () => {
    const id = await mail.queueEmail(invite)
    // The nightly job took the link out of this failed email (no link of the outbox is live in this test).
    await db.run("UPDATE outbox SET status = 'failed' WHERE id = ?", id)
    expect(await mail.scrubOldLinks()).toBeGreaterThan(0)
    expect((await row(id))?.text).toContain('[link removed after sending]')
    expect(await mail.requeue(id!)).toBe('Its set-password link was taken out, so it cannot be sent again. Send a new set-password link instead.')
    expect((await row(id))?.status).toBe('failed')
  })

  it('the flush does not send one that is queued; it is marked failed and says why', async () => {
    const id = await mail.queueEmail(invite)
    await mail.scrubOldLinks()
    expect((await row(id))?.text).toContain('[link removed after sending]')
    const before = sentTo.length
    await mail.flushOutbox()
    expect(sentTo.slice(before)).not.toContain('newcomer@example.com')
    expect(await row(id)).toMatchObject({ status: 'failed', last_error: 'Its set-password link was taken out, so it cannot be sent again. Send a new set-password link instead.' })
  })
})

describe('a mail server that accepts the connection and then says nothing', () => {
  let server: Server
  const sockets: Socket[] = []
  let port = 0
  let mail: typeof import('@/lib/notify/mail')
  const letter = (toEmail: string) => ({ toEmail, toName: null, kind: 'task-assigned', subject: 'A task', paragraphs: ['Hello.'], href: '/tasks', linkLabel: 'Open it' })
  const row = (id: string | null) => db.get<{ status: string; tries: number; last_error: string | null }>('SELECT status, tries, last_error FROM outbox WHERE id = ?', id)

  beforeAll(async () => {
    server = createServer((s) => void sockets.push(s)) // accepts, never writes a greeting
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    port = (server.address() as { port: number }).port
    Object.assign(process.env, { SMTP_URL: `smtp://127.0.0.1:${port}`, MAIL_FROM: 'desk@example.test', DESK_PUBLIC_URL: 'https://desk.example.test' })
    mail = await import('@/lib/notify/mail')
    realMail.on = true
    // Only this test's emails wait in the queue.
    await db.run("UPDATE outbox SET status = 'held' WHERE status = 'queued'")
  })
  afterAll(async () => {
    realMail.on = false
    for (const k of ['SMTP_URL', 'MAIL_FROM', 'DESK_PUBLIC_URL']) delete process.env[k]
    for (const s of sockets) s.destroy()
    await new Promise<void>((done) => server.close(() => done()))
  })

  it('flushOutbox(3) comes back within 25 seconds and counts a failed try', async () => {
    const first = await mail.queueEmail(letter('silent1@example.com'))
    const started = Date.now()
    const out = await mail.flushOutbox(3)
    expect(Date.now() - started).toBeLessThan(25_000)
    expect(out).toEqual({ sent: 0, failed: 0 })
    const r = await row(first)
    expect(r?.status).toBe('queued')
    expect(r?.tries).toBe(1)
    expect(r?.last_error).toBeTruthy()
  }, 40_000)

  it('stops taking new emails once its time is spent; the rest stay queued untried', async () => {
    await db.run("UPDATE outbox SET status = 'held' WHERE status = 'queued'")
    const ids = [await mail.queueEmail(letter('silent2@example.com')), await mail.queueEmail(letter('silent3@example.com')), await mail.queueEmail(letter('silent4@example.com'))]
    const started = Date.now()
    await mail.flushOutbox(3, 1_000)
    expect(Date.now() - started).toBeLessThan(25_000)
    const rows = await Promise.all(ids.map(row))
    expect(rows.map((r) => r?.tries)).toEqual([1, 0, 0])
    expect(rows.every((r) => r?.status === 'queued')).toBe(true)
  }, 40_000)
})
