// R8: one rule for a Retainer's current Cycle (lib/cycle-rule.ts), on the seeded demo desk. The job makes next month's
// Cycle five days early; until the month turns, every read still shows this month's Cycle, and the Dashboard's lists
// look at every Cycle. M is the month of today, N the month after, L the last day of M, F the first day of N.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'
import type { User } from '@/lib/types'

let temp: { dir: string; done: () => Promise<void> }
let db: typeof import('@/lib/db')
let projects: typeof import('@/lib/projects')
let dashboardFor: typeof import('@/lib/dashboard').dashboardFor
let workstreamDetail: typeof import('@/lib/workstreams').workstreamDetail
let makeDueCycles: typeof import('@/lib/jobs/cycles').makeDueCycles
let addDays: typeof import('@/lib/format').addDays
let currentCycleOf: typeof import('@/lib/cycle-rule').currentCycleOf
let TODAY: string, M: string, N: string, L: string, F: string
let Ishaan: User, Zoya: User

const person = async (name: string): Promise<User> => {
  const u = await db.get<User>('SELECT * FROM users WHERE name = ?', name)
  if (!u) throw new Error(`no ${name}`)
  return u
}

beforeAll(async () => {
  temp = useTempDb('ddesk_ucyclewindow')
  process.env.DESK_DEMO = '1' // before the first import: lib/schema.ts reads it when it prepares
  db = await import('@/lib/db')
  const format = await import('@/lib/format')
  addDays = format.addDays
  TODAY = format.today()
  await db.get('SELECT 1 AS one') // the tables are made and the demo desk is seeded here
  projects = await import('@/lib/projects')
  ;({ dashboardFor } = await import('@/lib/dashboard'))
  ;({ workstreamDetail } = await import('@/lib/workstreams'))
  ;({ makeDueCycles } = await import('@/lib/jobs/cycles'))
  ;({ currentCycleOf } = await import('@/lib/cycle-rule'))
  const { nextMonth } = await import('@/lib/retainers')
  M = TODAY.slice(0, 7)
  N = nextMonth(M)
  F = `${N}-01`
  L = addDays(F, -1)
  Ishaan = await person('Ishaan Rao')
  Zoya = await person('Zoya Fernandes')
}, 120_000)

afterAll(async () => {
  await temp.done()
})

const CODES = ['SD-26-011', 'SD-26-012']
type Line = { id: string; category: string; stage_name: string | null; cycle_month: string | null }
const retainerLines = async (on: string): Promise<Record<string, Line[]>> => {
  const list = await projects.listProjects(Ishaan, {}, on)
  return Object.fromEntries(
    CODES.map((code) => [
      code,
      list.find((p) => p.code === code)!.workstreams.filter((w) => w.kind === 'retainer')
        .map((w) => ({ id: w.id, category: w.category, stage_name: w.stage_name, cycle_month: w.cycle_month })),
    ]),
  )
}
const projectDeliverables = async (on: string) =>
  Object.fromEntries((await projects.listProjects(Ishaan, {}, on)).filter((p) => CODES.includes(p.code)).map((p) => [p.code, p.deliverables]))
const dashIds = async (on: string) => {
  const d = await dashboardFor(Ishaan, on)
  return { internalReview: d.deliverables.internalReview.map((x) => x.id).sort(), withClient: d.deliverables.withClient.map((x) => x.id).sort() }
}

describe('currentCycleOf', () => {
  it('the month of the day, else the latest, else none', () => {
    const cycles = [{ month: '2026-11' }, { month: '2027-01' }, { month: '2026-12' }]
    expect(currentCycleOf(cycles, '2026-12-31')).toEqual({ month: '2026-12' })
    expect(currentCycleOf(cycles, '2027-01-01')).toEqual({ month: '2027-01' })
    expect(currentCycleOf(cycles, '2027-03-05')).toEqual({ month: '2027-01' })
    expect(currentCycleOf(cycles, '2026-10-05')).toEqual({ month: '2027-01' })
    expect(currentCycleOf([], '2026-12-31')).toBeNull()
  })
})

describe('the last days of a month on the demo desk', () => {
  let lines: Record<string, Line[]>
  let counts: Record<string, unknown>
  let ids: { internalReview: string[]; withClient: string[] }
  const stages: Record<string, string | null> = {}

  it('before the job runs: nextCycle names the day, the month and the three Retainers within 14 days only', async () => {
    const madeOn = addDays(F, -5)
    const expected = { made_on: madeOn, month: N, retainers: 3 }
    expect((await dashboardFor(Ishaan, addDays(F, -19))).nextCycle).toEqual(expected)
    expect((await dashboardFor(Ishaan, madeOn)).nextCycle).toEqual(expected)
    expect((await dashboardFor(Ishaan, addDays(F, -20))).nextCycle).toBeNull()
    expect((await dashboardFor(Ishaan, addDays(F, -4))).nextCycle).toBeNull()
    expect((await dashboardFor(Zoya, madeOn)).nextCycle).toEqual({ ...expected, retainers: 1 })
  })

  it('today: the Retainer lines read this month', async () => {
    lines = await retainerLines(TODAY)
    expect(lines['SD-26-011'].map((l) => l.category)).toEqual(['social_media'])
    expect(lines['SD-26-012'].map((l) => l.category).sort()).toEqual(['performance_marketing', 'social_media'])
    for (const l of Object.values(lines).flat()) {
      expect(l.cycle_month).toBe(M)
      expect(l.stage_name).toBeTruthy()
      stages[l.id] = (await workstreamDetail(Ishaan, l.id, TODAY))!.currentStageId
    }
    counts = await projectDeliverables(TODAY)
    ids = await dashIds(TODAY)
    expect(ids.withClient.length).toBeGreaterThan(0)
  })

  it('the job on the last day makes the three next Cycles', async () => {
    expect(await makeDueCycles(L)).toEqual({ made: 3 })
  })

  it('on the last day, after the job: every read still shows this month', async () => {
    expect(await retainerLines(L)).toEqual(lines)
    expect(await projectDeliverables(L)).toEqual(counts)
    const page = await projects.projectPage(Ishaan, 'SD-26-012', L)
    expect(
      page!.workstreams.filter((w) => w.kind === 'retainer').map((w) => ({ id: w.id, category: w.category, stage_name: w.stage_name, cycle_month: w.cycle_month })),
    ).toEqual(lines['SD-26-012'])
    for (const l of Object.values(lines).flat()) expect((await workstreamDetail(Ishaan, l.id, L))!.currentStageId).toBe(stages[l.id])
    expect(await dashIds(L)).toEqual(ids)
    expect((await dashboardFor(Ishaan, L)).nextCycle).toBeNull()
  })

  it('on the first day of next month: the lines read the new Cycle; the Dashboard still holds last month\'s work', async () => {
    const now = await retainerLines(F)
    for (const l of Object.values(now).flat()) {
      expect(l.cycle_month).toBe(N)
      const first = await db.get<{ name: string }>(
        'SELECT name FROM workstream_stages WHERE workstream_id = ? AND skipped = 0 ORDER BY sort, created_at, id LIMIT 1',
        l.id,
      )
      expect(l.stage_name).toBe(first?.name)
    }
    const sd11 = (await projects.listProjects(Ishaan, {}, F)).find((p) => p.code === 'SD-26-011')!
    const sql = await db.get<{ n: number }>(
      `SELECT count(*)::int AS n FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id
        WHERE w.project_id = ? AND w.archived_at IS NULL AND d.archived_at IS NULL
          AND (w.kind = 'fixed' OR d.cycle_id = (SELECT c.id FROM cycles c WHERE c.workstream_id = w.id AND c.month = ?))`,
      sd11.id,
      N,
    )
    expect(sd11.deliverables.total).toBe(sql?.n)
    const posts = (await dashboardFor(Ishaan, F)).deliverables.withClient.find((x) => x.name === 'Static posts, set 1')
    expect(posts).toMatchObject({ project_code: 'SD-26-012', cycle_month: M })
  })
})

describe('Out of scope stops at Delivered', () => {
  it('"Menu system" leaves the count and the rows while Delivered, and comes back', async () => {
    const menu = await db.get<{ id: string; state: string }>(
      `SELECT d.id, d.state FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id
        WHERE p.code = 'SD-26-014' AND d.name = 'Menu system'`,
    )
    expect(menu).toBeTruthy()
    const branding = async () =>
      (await projects.listProjects(Ishaan)).find((p) => p.code === 'SD-26-014')!.workstreams.find((w) => w.category === 'branding')!.out_of_scope
    const before = await dashboardFor(Ishaan)
    expect(before.attention.rows.some((r) => r.kind === 'out_of_scope' && r.id === menu!.id)).toBe(true)
    expect(await branding()).toBe(1)

    await db.run("UPDATE deliverables SET state = 'delivered' WHERE id = ?", menu!.id)
    const after = await dashboardFor(Ishaan)
    expect(after.attention.outOfScope).toBe(before.attention.outOfScope - 1)
    expect(after.attention.rows.some((r) => r.kind === 'out_of_scope' && r.id === menu!.id)).toBe(false)
    expect(await branding()).toBe(0)

    await db.run('UPDATE deliverables SET state = ? WHERE id = ?', menu!.state, menu!.id)
    expect((await dashboardFor(Ishaan)).attention.outOfScope).toBe(before.attention.outOfScope)
    expect(await branding()).toBe(1)
  })
})
