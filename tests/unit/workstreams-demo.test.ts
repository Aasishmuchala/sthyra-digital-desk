// The Project page's Workstream, Deliverable and Retainer reads on the seeded demo desk: why a line reads late, who
// Blocked it, the states each person's controls offer (proved against setDeliverableState itself), a Deliverable's next
// task, a Cycle's dates, the day the job makes next month's Cycle, and a Milestone added to a Cycle.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'
import { DELIVERABLE_STATES } from '@/lib/domain'
import type { User } from '@/lib/types'

let temp: { dir: string; done: () => Promise<void> }
let db: typeof import('@/lib/db')
let ws: typeof import('@/lib/workstreams')
let dl: typeof import('@/lib/deliverables')
let rt: typeof import('@/lib/retainers')
let fmt: typeof import('@/lib/format')
let ishaan: User
let TODAY: string

const DENIED = 'You cannot do that.'
const NOT_CLIENT = 'A deliverable can only go to Changes requested from With client.'
const MISSING = { ok: false, error: 'That was not found.' }

const person = async (name: string): Promise<User> => {
  const u = await db.get<User>('SELECT id, email, name, level, job, theme, active, client_id FROM users WHERE name = ?', name)
  if (!u) throw new Error(`no ${name}`)
  return u
}
const workstream = async (code: string, category: string): Promise<string> =>
  (await db.get<{ id: string }>(
    'SELECT w.id FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE p.code = ? AND w.category = ?',
    code,
    category,
  ))!.id

const ROLLBACK = new Error('roll back')
/** What setDeliverableState answers, with everything it wrote rolled back. */
async function tryMove(actor: User, id: string, to: (typeof DELIVERABLE_STATES)[number]) {
  let answer: Awaited<ReturnType<typeof dl.setDeliverableState>> | undefined
  try {
    await db.tx(async () => {
      answer = await dl.setDeliverableState(actor, id, to)
      throw ROLLBACK
    })
  } catch (e) {
    if (e !== ROLLBACK) throw e
  }
  return answer!
}

beforeAll(async () => {
  temp = useTempDb('ddesk_uworkstreamsdemo')
  process.env.DESK_DEMO = '1' // before the first import: the demo desk is seeded when the tables are made
  db = await import('@/lib/db')
  ws = await import('@/lib/workstreams')
  dl = await import('@/lib/deliverables')
  rt = await import('@/lib/retainers')
  fmt = await import('@/lib/format')
  await db.get('SELECT 1 AS one')
  TODAY = fmt.today()
  ishaan = await person('Ishaan Rao')
}, 120_000)

afterAll(async () => {
  await temp.done()
})

describe('workstreamDetail: late and blocked_by_name', () => {
  it('the Website line of SD-26-009 is late by its Milestone "Website launch", four days', async () => {
    const d = await ws.workstreamDetail(ishaan, await workstream('SD-26-009', 'website'))
    expect(d?.late).toEqual({ days: 4, was_due_on: fmt.addDays(TODAY, -4), what: 'milestone', name: 'Website launch' })
    expect(d?.delayed).toBe(true)
  })

  it('the Branding line of SD-26-011 is late by its Deliverable "Brand guidelines", two days, and is not Delayed', async () => {
    const d = await ws.workstreamDetail(ishaan, await workstream('SD-26-011', 'branding'))
    expect(d?.late).toEqual({ days: 2, was_due_on: fmt.addDays(TODAY, -2), what: 'deliverable', name: 'Brand guidelines' })
    expect(d?.delayed).toBe(false)
  })

  it('the Campaigns line of SD-26-015 was Blocked by Meera Pillai; a line not Blocked has no name', async () => {
    const d = await ws.workstreamDetail(ishaan, await workstream('SD-26-015', 'campaigns'))
    expect(d?.workstream.blocked_at).toBeTruthy()
    expect(d?.blocked_by_name).toBe('Meera Pillai')
    expect((await ws.workstreamDetail(ishaan, await workstream('SD-26-009', 'website')))?.blocked_by_name).toBeNull()
  })
})

describe('DeliverableRow.allowed_states', () => {
  it('is exactly the states setDeliverableState accepts, for every Deliverable each of four people can see', async () => {
    const events = async () => (await db.get<{ n: number }>('SELECT count(*)::int AS n FROM deliverable_events'))!.n
    const before = await events()
    let checked = 0
    for (const name of ['Ishaan Rao', 'Meera Pillai', 'Zoya Fernandes', 'Rohan Das']) {
      const u = await person(name)
      const rows = await dl.listDeliverables(u, { archived: true })
      expect(rows.length, name).toBeGreaterThan(0)
      for (const d of rows) {
        const accepted: string[] = []
        for (const to of DELIVERABLE_STATES) {
          if (to === d.state) continue
          const answer = await tryMove(u, d.id, to)
          if (answer.ok) accepted.push(to)
          // Every refusal is the permission answer, or the round rule's own words.
          else expect([DENIED, NOT_CLIENT], `${name} ${d.name} ${d.state} → ${to}: ${answer.error}`).toContain(answer.error)
          checked += 1
        }
        expect(d.allowed_states, `${name}: ${d.name} (${d.state})`).toEqual(accepted)
        expect(d.can_set_state).toBe(d.allowed_states.length > 0)
        expect(d.allowed_states).not.toContain(d.state)
      }
    }
    expect(checked).toBeGreaterThan(100)
    expect(await events()).toBe(before) // every try was rolled back
  }, 120_000)

  it('a Member is offered only moves up to Internal review on what they work on; a Manager more', async () => {
    const zoya = await person('Zoya Fernandes')
    for (const d of await dl.listDeliverables(zoya)) {
      for (const s of d.allowed_states) expect(['not_started', 'in_progress', 'internal_review']).toContain(s)
    }
    const meera = await person('Meera Pillai')
    const withClient = (await dl.listDeliverables(meera)).find((d) => d.state === 'with_client')
    expect(withClient?.allowed_states).toContain('changes_requested')
  })
})

describe('DeliverableRow.next_task', () => {
  it('"Brand guidelines" has its open dated task due first, by plain SQL', async () => {
    const row = (await dl.listDeliverables(ishaan)).find((d) => d.name === 'Brand guidelines')!
    const first = await db.get<{ id: string; title: string; due_on: string }>(
      `SELECT id, title, due_on FROM tasks WHERE deliverable_id = ? AND archived_at IS NULL AND state <> 'done' AND due_on IS NOT NULL
        ORDER BY due_on, title, id LIMIT 1`,
      row.id,
    )
    expect(first).toBeTruthy()
    expect(row.next_task).toEqual(first)
  })

  it('every row agrees with plain SQL, null when there is no open dated task', async () => {
    for (const row of await dl.listDeliverables(ishaan, { archived: true })) {
      const first = await db.get<{ id: string; title: string; due_on: string }>(
        `SELECT id, title, due_on FROM tasks WHERE deliverable_id = ? AND archived_at IS NULL AND state <> 'done' AND due_on IS NOT NULL
          ORDER BY due_on, title, id LIMIT 1`,
        row.id,
      )
      expect(row.next_task, row.name).toEqual(first ?? null)
    }
  })
})

describe('Retainers', () => {
  it('cyclesOf rows carry the stage_id, starts_on and ends_on of their cycles rows', async () => {
    const retainers = await db.all<{ id: string }>("SELECT id FROM workstreams WHERE kind = 'retainer' AND archived_at IS NULL")
    expect(retainers.length).toBeGreaterThan(0)
    for (const r of retainers) {
      const rows = await rt.cyclesOf(ishaan, r.id)
      const plain = await db.all<{ id: string; stage_id: string | null; starts_on: string; ends_on: string }>(
        'SELECT id, stage_id, starts_on, ends_on FROM cycles WHERE workstream_id = ? ORDER BY month DESC',
        r.id,
      )
      expect(rows.map(({ id, stage_id, starts_on, ends_on }) => ({ id, stage_id, starts_on, ends_on }))).toEqual(plain)
    }
  })

  it('nextCycleMadeOn: the first day of next month less five days', () => {
    expect(rt.CYCLE_LEAD_DAYS).toBe(5)
    expect(rt.nextCycleMadeOn('2026-12-07')).toBe('2026-12-27')
    expect(rt.nextCycleMadeOn('2026-12-28')).toBe('2026-12-27')
    expect(rt.nextCycleMadeOn('2027-02-10')).toBe('2027-02-24')
    expect(rt.nextCycleMadeOn()).toBe(rt.nextCycleMadeOn(TODAY))
  })
})

describe('addMilestone into a Cycle', () => {
  it('writes the Cycle and recurring; a Cycle of another Workstream is not found', async () => {
    const social = await workstream('SD-26-011', 'social_media')
    const dec = (await db.get<{ id: string }>('SELECT id FROM cycles WHERE workstream_id = ? AND month = ?', social, ws.monthOf(TODAY)))!.id
    const made = await ws.addMilestone(ishaan, social, { name: 'Monthly report sent', dueOn: fmt.addDays(TODAY, 10), cycleId: dec, recurring: true })
    expect(made.ok).toBe(true)
    const id = (made as { ok: true; data: { id: string } }).data.id
    expect(await db.get('SELECT cycle_id, recurring FROM milestones WHERE id = ?', id)).toEqual({ cycle_id: dec, recurring: 1 })

    const other = (await db.get<{ id: string }>(
      "SELECT c.id FROM cycles c JOIN workstreams w ON w.id = c.workstream_id WHERE w.id <> ? AND w.kind = 'retainer' LIMIT 1",
      social,
    ))!.id
    expect(await ws.addMilestone(ishaan, social, { name: 'Elsewhere', cycleId: other })).toEqual(MISSING)

    // Without a Cycle it goes where a new task would: the Cycle for the month of the day.
    const plain = await ws.addMilestone(ishaan, social, { name: 'Shoot day' })
    expect(plain.ok).toBe(true)
    expect(await db.get('SELECT cycle_id, recurring FROM milestones WHERE id = ?', (plain as { ok: true; data: { id: string } }).data.id)).toEqual({ cycle_id: dec, recurring: 0 })
  })
})
