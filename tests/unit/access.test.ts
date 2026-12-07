// lib/access.ts: every cell of the rule table for Admin, Manager and Member, with every context flag true and false;
// nothing at all for the Client Level or an inactive person; the "Changes requested only after With client" rule for
// every Level; and (on the test world) that a Member cannot reach another Project's rows.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Action, Ctx } from '@/lib/access'
import { DELIVERABLE_STATES, type DeliverableState, type Level } from '@/lib/domain'
import type { User } from '@/lib/types'
import { useTempDb } from './helpers/tempdb'
import type { World } from './helpers/world'

// lib/access.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_uaccess')
const access = await import('@/lib/access')
const { ACTIONS, can } = access

const user = (level: Level, active = 1): User => ({
  id: `u-${level}`,
  email: `${level}@x.test`,
  name: level,
  level,
  job: null,
  theme: 'lavender',
  active,
  client_id: null,
})

const FLAGS = ['onProject', 'ownTask', 'madeTask', 'worksOn', 'self', 'addedByMe'] as const
type Flags = Pick<Ctx, (typeof FLAGS)[number]>

/** Every combination of the six flags (64). */
const ALL_FLAGS: Flags[] = Array.from({ length: 1 << FLAGS.length }, (_, n) =>
  Object.fromEntries(FLAGS.map((f, i) => [f, (n & (1 << i)) !== 0])),
)

const MEMBER_FROM: DeliverableState[] = ['not_started', 'in_progress', 'internal_review', 'changes_requested']
const MEMBER_TO: DeliverableState[] = ['not_started', 'in_progress', 'internal_review']

/** The table, written again from the plan, as the expected answer for each Level. */
const TABLE: Record<Action, { admin: boolean; manager: boolean; member: (c: Ctx) => boolean }> = {
  'settings.people': { admin: true, manager: false, member: () => false },
  'settings.design': { admin: true, manager: false, member: () => false },
  'settings.activity': { admin: true, manager: false, member: () => false },
  'settings.outbox': { admin: true, manager: false, member: () => false },
  'figures.company': { admin: true, manager: false, member: () => false },
  'templates.edit': { admin: true, manager: true, member: () => false },
  'client.view': { admin: true, manager: true, member: () => false },
  'client.edit': { admin: true, manager: true, member: () => false },
  'enquiry.view': { admin: true, manager: true, member: () => false },
  'enquiry.edit': { admin: true, manager: true, member: () => false },
  'money.view': { admin: true, manager: true, member: () => false },
  'money.edit': { admin: true, manager: true, member: () => false },
  'project.create': { admin: true, manager: true, member: () => false },
  'project.edit': { admin: true, manager: true, member: () => false },
  'project.view': { admin: true, manager: true, member: (c) => !!c.onProject },
  'workstream.edit': { admin: true, manager: true, member: () => false },
  'deliverable.edit': { admin: true, manager: true, member: () => false },
  'deliverable.state': {
    admin: true,
    manager: true,
    member: (c) => !!c.worksOn && MEMBER_FROM.includes(c.from!) && MEMBER_TO.includes(c.to!),
  },
  'link.add': { admin: true, manager: true, member: (c) => !!c.onProject },
  'link.archive': { admin: true, manager: true, member: (c) => !!c.addedByMe },
  'task.create': { admin: true, manager: true, member: (c) => !!c.onProject && !!c.self },
  'task.edit': { admin: true, manager: true, member: (c) => !!c.ownTask || !!c.madeTask },
  'task.assign': { admin: true, manager: true, member: () => false },
  'task.state': { admin: true, manager: true, member: (c) => !!c.ownTask },
  'task.checklist': { admin: true, manager: true, member: (c) => !!c.ownTask },
  'task.comment': { admin: true, manager: true, member: (c) => !!c.onProject },
  'team.directory': { admin: true, manager: true, member: () => true },
  'dashboard.view': { admin: true, manager: true, member: () => true },
  'calendar.view': { admin: true, manager: true, member: () => true },
  'search.use': { admin: true, manager: true, member: () => true },
  'team.workload': { admin: true, manager: true, member: (c) => !!c.self },
}

/** For deliverable.state: every from/to pair; for everything else one context without states. */
const states = (action: Action): { from?: DeliverableState; to?: DeliverableState }[] =>
  action === 'deliverable.state' ? DELIVERABLE_STATES.flatMap((from) => DELIVERABLE_STATES.map((to) => ({ from, to }))) : [{}]

/** The one rule for every Level: Changes requested only follows With client. */
const revisionRule = (action: Action, c: Ctx) => !(action === 'deliverable.state' && c.to === 'changes_requested' && c.from !== 'with_client')

describe('can: the rule table', () => {
  it('lists every action exactly once', () => {
    expect([...ACTIONS].sort()).toEqual(Object.keys(TABLE).sort())
    expect(new Set(ACTIONS).size).toBe(ACTIONS.length)
  })

  for (const level of ['admin', 'manager', 'member'] as const) {
    describe(level, () => {
      const actor = user(level)
      for (const action of ACTIONS) {
        it(action, () => {
          let checked = 0
          for (const flags of ALL_FLAGS) {
            for (const st of states(action)) {
              const ctx: Ctx = { ...flags, ...st }
              const row = TABLE[action]
              const base = level === 'member' ? row.member(ctx) : row[level]
              const want = base && revisionRule(action, ctx)
              expect(can(actor, action, ctx), `${level} ${action} ${JSON.stringify(ctx)}`).toBe(want)
              checked++
            }
          }
          expect(checked).toBeGreaterThanOrEqual(64)
        })
      }
    })
  }

  it('answers with no context at all as with every flag false', () => {
    for (const level of ['admin', 'manager', 'member'] as const) {
      for (const action of ACTIONS) {
        expect(can(user(level), action)).toBe(can(user(level), action, {}))
      }
    }
    expect(can(user('member'), 'project.view')).toBe(false)
    expect(can(user('member'), 'search.use')).toBe(true)
    expect(can(user('manager'), 'settings.people')).toBe(false)
  })
})

describe('can: the Client Level and inactive people get nothing', () => {
  const everyCtx: Ctx[] = ALL_FLAGS.flatMap((f) => [
    f,
    { ...f, from: 'not_started' as const, to: 'in_progress' as const },
    { ...f, from: 'with_client' as const, to: 'changes_requested' as const },
  ])
  const nobodies: [string, User][] = [
    ['clientLevel', user('client')],
    ['inactive member', user('member', 0)],
    ['inactive manager', user('manager', 0)],
    ['inactive admin', user('admin', 0)],
  ]
  for (const [label, actor] of nobodies) {
    it(label, () => {
      for (const action of ACTIONS) for (const ctx of everyCtx) expect(can(actor, action, ctx), `${label} ${action}`).toBe(false)
    })
  }
  it('nobody signed in', () => {
    for (const action of ACTIONS) expect(can(null, action, { onProject: true, self: true })).toBe(false)
  })
})

describe('can: Changes requested only after With client, for every Level', () => {
  for (const level of ['admin', 'manager', 'member'] as const) {
    it(level, () => {
      const actor = user(level)
      for (const from of DELIVERABLE_STATES) {
        const allowed = can(actor, 'deliverable.state', { worksOn: true, from, to: 'changes_requested' })
        // A Member may never send it to Changes requested; Admin and Manager only from With client.
        expect(allowed, `${level} ${from}`).toBe(level !== 'member' && from === 'with_client')
      }
      expect(can(actor, 'deliverable.state', { worksOn: true, to: 'changes_requested' })).toBe(false)
    })
  }
  it('Admin and Manager may move a Deliverable anywhere else', () => {
    for (const level of ['admin', 'manager'] as const) {
      expect(can(user(level), 'deliverable.state', { from: 'internal_review', to: 'with_client' })).toBe(true)
      expect(can(user(level), 'deliverable.state', { from: 'with_client', to: 'approved' })).toBe(true)
      expect(can(user(level), 'deliverable.state', { from: 'approved', to: 'delivered' })).toBe(true)
    }
  })
  it('a Member works only up to Internal review', () => {
    const m = user('member')
    expect(can(m, 'deliverable.state', { worksOn: true, from: 'changes_requested', to: 'in_progress' })).toBe(true)
    expect(can(m, 'deliverable.state', { worksOn: true, from: 'internal_review', to: 'with_client' })).toBe(false)
    expect(can(m, 'deliverable.state', { worksOn: true, from: 'with_client', to: 'in_progress' })).toBe(false)
    expect(can(m, 'deliverable.state', { worksOn: false, from: 'not_started', to: 'in_progress' })).toBe(false)
  })
})

describe('the database helpers, on the test world', () => {
  let db: typeof import('@/lib/db')
  let w: World

  beforeAll(async () => {
    db = await import('@/lib/db')
    const { makeWorld } = await import('./helpers/world')
    w = await makeWorld()
  }, 120_000)

  afterAll(async () => {
    await temp.done()
  })

  it('hides Project B and everything in it from memberA', async () => {
    expect(await access.projectFor(w.B.id, w.memberA)).toBeNull()
    expect(await access.taskFor(w.B.task, w.memberA)).toBeNull()
    expect(await access.deliverableFor(w.B.deliverable, w.memberA)).toBeNull()
    expect(await access.workstreamFor(w.B.workstream, w.memberA)).toBeNull()
    expect(await access.milestoneFor(w.B.milestone, w.memberA)).toBeNull()
  })

  it('answers Project A and its rows to memberA', async () => {
    const p = await access.projectFor(w.A.id, w.memberA)
    expect(p?.row.code).toBe('SD-26-001')
    expect(p?.project.id).toBe(w.A.id)
    const t = await access.taskFor(w.A.task, w.memberA)
    expect(t?.row.id).toBe(w.A.task)
    expect(t?.project.code).toBe('SD-26-001')
    const d = await access.deliverableFor(w.A.deliverable, w.memberA)
    expect(d?.row.owner_id).toBe(w.memberA.id)
    expect(d?.project.id).toBe(w.A.id)
    const ws = await access.workstreamFor(w.A.workstream, w.memberA)
    expect(ws?.row.stage_id).toBe(w.A.stages[0])
    expect(ws?.project.id).toBe(w.A.id)
    const m = await access.milestoneFor(w.A.milestone, w.memberA)
    expect(m?.project.id).toBe(w.A.id)
  })

  it('answers both Projects to Admin and Manager, and neither to the outsider, the Client Level or the inactive', async () => {
    for (const u of [w.admin, w.manager]) {
      expect((await access.projectFor(w.A.id, u))?.row.id).toBe(w.A.id)
      expect((await access.taskFor(w.B.task, u))?.project.id).toBe(w.B.id)
    }
    for (const u of [w.outsider, w.clientLevel, w.inactive]) {
      expect(await access.projectFor(w.A.id, u)).toBeNull()
      expect(await access.deliverableFor(w.A.deliverable, u)).toBeNull()
    }
  })

  it('answers null for a missing row', async () => {
    expect(await access.taskFor('no-such-task', w.admin)).toBeNull()
    expect(await access.cycleFor('no-such-cycle', w.admin)).toBeNull()
  })

  it('never selects a money column', async () => {
    const p = await access.projectFor(w.A.id, w.admin)
    expect(Object.keys(p!.row).some((k) => /value|monthly/.test(k))).toBe(false)
    const t = await access.taskFor(w.A.task, w.admin)
    expect(Object.keys(t!.project).some((k) => /value|monthly/.test(k))).toBe(false)
  })

  it('projectScope narrows a query to the viewer’s Projects', async () => {
    const codes = async (u: User) => {
      const scope = access.projectScope(u)
      return (await db.all<{ code: string }>(`SELECT code FROM projects p WHERE ${scope.sql} ORDER BY code`, ...scope.params)).map((r) => r.code)
    }
    expect(await codes(w.memberA)).toEqual(['SD-26-001'])
    expect(await codes(w.memberB)).toEqual(['SD-26-002'])
    expect(await codes(w.manager)).toEqual(['SD-26-001', 'SD-26-002'])
    expect(await codes(w.admin)).toEqual(['SD-26-001', 'SD-26-002'])
    expect(await codes(w.outsider)).toEqual([])
    expect(await codes(w.clientLevel)).toEqual([])
    expect(await codes(w.inactive)).toEqual([])
    const other = access.projectScope(w.memberA, 'q')
    expect(other.sql.startsWith('q.id IN')).toBe(true)
  })

  it('isOnProject and worksOnDeliverable read the database', async () => {
    expect(await access.isOnProject(w.memberA.id, w.A.id)).toBe(true)
    expect(await access.isOnProject(w.memberA.id, w.B.id)).toBe(false)
    expect(await access.worksOnDeliverable(w.memberA.id, w.A.deliverable)).toBe(true)
    expect(await access.worksOnDeliverable(w.memberB.id, w.A.deliverable)).toBe(false)
    // An assignee of an unarchived task linked to the Deliverable works on it; an archived task does not count.
    await db.run('UPDATE tasks SET deliverable_id = ?, assignee_id = ? WHERE id = ?', w.A.deliverable, w.outsider.id, w.A.task)
    expect(await access.worksOnDeliverable(w.outsider.id, w.A.deliverable)).toBe(true)
    await db.run('UPDATE tasks SET archived_at = ? WHERE id = ?', db.now(), w.A.task)
    expect(await access.worksOnDeliverable(w.outsider.id, w.A.deliverable)).toBe(false)
    await db.run('UPDATE tasks SET deliverable_id = NULL, assignee_id = ?, archived_at = NULL WHERE id = ?', w.memberA.id, w.A.task)
  })

  it('every finder answers null, without a database error, for an id that is not a string', async () => {
    // What a tampered call to a server action can send where an id belongs (none at all arrives as undefined).
    const shapes: unknown[] = [undefined, null, 5, {}, [], 'x'.repeat(5000)]
    const finders = {
      projectFor: access.projectFor, workstreamFor: access.workstreamFor, cycleFor: access.cycleFor,
      milestoneFor: access.milestoneFor, deliverableFor: access.deliverableFor, taskFor: access.taskFor,
    }
    for (const [name, find] of Object.entries(finders)) {
      for (const bad of shapes) expect(await find(bad as string, w.admin), `${name}(${JSON.stringify(bad)?.slice(0, 12)})`).toBeNull()
    }
    await expect(access.requireProject(undefined as unknown as string, w.admin)).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/)
  })

  it('the test world has its counters and Contacts', async () => {
    expect(await db.get('SELECT n FROM counters WHERE key = ?', 'project-26')).toEqual({ n: 2 })
    expect((await db.all('SELECT id FROM contacts WHERE client_id = ?', w.client)).length).toBe(2)
  })
})
