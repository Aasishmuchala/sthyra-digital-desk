// lib/seed.ts: the demo desk is the mock-ups' sample world, and the counts on the approved screens come out of the data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import postgres from 'postgres'
import { useTempDb } from './helpers/tempdb'

let temp: { dir: string; done: () => Promise<void> }
let db: typeof import('@/lib/db')
let TODAY: string

const count = async (sql: string, ...params: (string | number)[]): Promise<number> =>
  Number((await db.get<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) q`, ...params))?.n)

beforeAll(async () => {
  temp = useTempDb('ddesk_useed')
  process.env.DESK_DEMO = '1' // before the first import: lib/schema.ts reads it when it prepares
  db = await import('@/lib/db')
  TODAY = (await import('@/lib/format')).today()
  await db.get('SELECT 1 AS one') // the tables are made and the demo desk is seeded here
}, 120_000)

afterAll(async () => {
  await temp.done()
})

const PEOPLE: [string, number, number, number][] = [
  ['Ishaan Rao', 1, 1, 0],
  ['Meera Pillai', 5, 0, 1],
  ['Kabir Sethi', 4, 0, 0],
  ['Ananya Iyer', 11, 3, 1],
  ['Nikhil Verma', 9, 2, 1],
  ['Tara Menon', 8, 2, 0],
  ['Rohan Das', 6, 2, 0],
  ['Dev Malhotra', 5, 1, 0],
  ['Farah Khan', 4, 2, 0],
  ['Zoya Fernandes', 2, 1, 0],
]

describe('the demo desk', () => {
  it('has 11 people: 1 Admin, 2 Managers, 8 Members, one invite not yet accepted', async () => {
    expect(await count('SELECT 1 FROM users')).toBe(11)
    const rows = await db.all<{ level: string; n: number }>('SELECT level, count(*)::int AS n FROM users GROUP BY level')
    expect(Object.fromEntries(rows.map((r) => [r.level, r.n]))).toEqual({ admin: 1, manager: 2, member: 8 })
    expect(await count('SELECT 1 FROM users WHERE password_changed_at IS NULL')).toBe(1)
    const aditi = await db.get<{ n: number }>(
      `SELECT count(*)::int AS n FROM users u JOIN reset_tokens t ON t.user_id = u.id
        WHERE u.name = 'Aditi Bose' AND u.password_changed_at IS NULL AND t.kind = 'invite' AND t.used_at IS NULL AND t.created_at = ?`,
      new Date(`${(await import('@/lib/format')).addDays(TODAY, -2)}T11:00:00+05:30`).toISOString(),
    )
    expect(aditi?.n).toBe(1)
  })

  it('has 13 clients and 16 Enquiries (4 open, 2 Lost, 10 Won)', async () => {
    expect(await count('SELECT 1 FROM clients')).toBe(13)
    expect(await count('SELECT 1 FROM contacts WHERE is_primary = 1')).toBe(13)
    expect(await count('SELECT 1 FROM contacts')).toBe(15)
    expect(await count('SELECT 1 FROM enquiries')).toBe(16)
    expect(await count("SELECT 1 FROM enquiries WHERE stage IN ('new','discovery','proposal_sent')")).toBe(4)
    expect(await count("SELECT 1 FROM enquiries WHERE stage = 'lost'")).toBe(2)
    expect(await count("SELECT 1 FROM enquiries WHERE stage = 'won'")).toBe(10)
    const open = await db.get<{ once: number; monthly: number }>(
      `SELECT coalesce(sum(expected_value) FILTER (WHERE expected_monthly = 0), 0)::bigint AS once,
              coalesce(sum(expected_value) FILTER (WHERE expected_monthly = 1), 0)::bigint AS monthly
         FROM enquiries WHERE stage IN ('new','discovery','proposal_sent')`,
    )
    expect([Number(open?.once), Number(open?.monthly)]).toEqual([1550000, 320000])
  })

  it('has the ten Projects: 6 Active, 1 Paused, 2 Completed, 1 Cancelled', async () => {
    const codes = await db.all<{ code: string }>('SELECT code FROM projects ORDER BY code')
    expect(codes.map((r) => r.code)).toEqual([
      'SD-26-004', 'SD-26-006', 'SD-26-008', 'SD-26-009', 'SD-26-010', 'SD-26-011', 'SD-26-012', 'SD-26-013', 'SD-26-014', 'SD-26-015',
    ])
    const rows = await db.all<{ status: string; n: number }>('SELECT status, count(*)::int AS n FROM projects GROUP BY status')
    expect(Object.fromEntries(rows.map((r) => [r.status, r.n]))).toEqual({ active: 6, paused: 1, completed: 2, cancelled: 1 })
    // every Project has its own Won Enquiry
    expect(await count("SELECT 1 FROM projects p JOIN enquiries e ON e.id = p.enquiry_id WHERE e.stage = 'won'")).toBe(10)
    expect((await db.get<{ n: number }>('SELECT n FROM counters WHERE key = ?', 'project-26'))?.n).toBe(15)
    expect((await db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'studio_theme'"))?.value).toBe('lavender')
  })

  it('has 15 Workstreams: 3 Retainers, exactly 1 Blocked', async () => {
    expect(await count('SELECT 1 FROM workstreams')).toBe(15)
    expect(await count("SELECT 1 FROM workstreams WHERE kind = 'retainer'")).toBe(3)
    expect(await count('SELECT 1 FROM workstreams WHERE blocked_at IS NOT NULL')).toBe(1)
    expect(await count("SELECT 1 FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE p.code = 'SD-26-015' AND w.blocked_at IS NOT NULL")).toBe(1)
    // a Retainer has a Cycle for the current month; Meridian's Performance Marketing also has last month's
    expect(await count('SELECT 1 FROM cycles WHERE month = ?', TODAY.slice(0, 7))).toBe(3)
    expect(await count('SELECT 1 FROM cycles')).toBe(4)
  })

  it('gives Zoya Fernandes SD-26-011 and nothing else', async () => {
    const rows = await db.all<{ code: string }>(
      `SELECT p.code FROM project_members m JOIN users u ON u.id = m.user_id JOIN projects p ON p.id = m.project_id
        WHERE u.name = 'Zoya Fernandes'`,
    )
    expect(rows.map((r) => r.code)).toEqual(['SD-26-011'])
  })

  it('has 55 open tasks, 3 overdue, 3 due today, 3 In review', async () => {
    const open = "parent_id IS NULL AND state <> 'done' AND archived_at IS NULL"
    expect(await count(`SELECT 1 FROM tasks WHERE ${open}`)).toBe(55)
    expect(await count(`SELECT 1 FROM tasks WHERE ${open} AND due_on < ?`, TODAY)).toBe(3)
    expect(await count(`SELECT 1 FROM tasks WHERE ${open} AND due_on = ?`, TODAY)).toBe(3)
    expect(await count("SELECT 1 FROM tasks WHERE parent_id IS NULL AND state = 'in_review'")).toBe(3)
    expect(await count("SELECT 1 FROM tasks WHERE parent_id IS NULL AND state = 'done'")).toBe(4)
    // nothing beyond the task table is due by 14 Dec or late
    const { addDays } = await import('@/lib/format')
    expect(await count(`SELECT 1 FROM tasks WHERE ${open} AND due_on <= ?`, addDays(TODAY, 7))).toBe(18)
  })

  it("marks the Retainers' Template tasks as repeating, so the next Cycle gets them, and the month's one-offs as not", async () => {
    const rows = await db.all<{ code: string; category: string; n: number }>(
      `SELECT p.code, w.category, count(*)::int AS n FROM tasks t JOIN workstreams w ON w.id = t.workstream_id JOIN projects p ON p.id = w.project_id
        WHERE t.recurring = 1 GROUP BY 1, 2 ORDER BY 1, 2`,
    )
    expect(rows).toEqual([
      { code: 'SD-26-011', category: 'social_media', n: 2 },
      { code: 'SD-26-012', category: 'performance_marketing', n: 4 },
      { code: 'SD-26-012', category: 'social_media', n: 4 },
    ])
    expect(await count('SELECT 1 FROM tasks WHERE recurring = 1 AND cycle_id IS NULL')).toBe(0)
    expect(await count("SELECT 1 FROM tasks WHERE recurring = 0 AND title IN ('Set up December ad sets', 'Storyboard for reel 04', 'Schedule week 2 posts')")).toBe(3)
  })

  it.each(PEOPLE)("matches the People table for %s: %i open, %i due this week, %i overdue", async (name, open, week, late) => {
    const { addDays } = await import('@/lib/format')
    const base = "FROM tasks t JOIN users u ON u.id = t.assignee_id WHERE u.name = ? AND t.parent_id IS NULL AND t.state <> 'done' AND t.archived_at IS NULL"
    expect(await count(`SELECT 1 ${base}`, name)).toBe(open)
    expect(await count(`SELECT 1 ${base} AND t.due_on >= ? AND t.due_on <= ?`, name, TODAY, addDays(TODAY, 6))).toBe(week)
    expect(await count(`SELECT 1 ${base} AND t.due_on < ?`, name, TODAY)).toBe(late)
  })

  it('keeps the Deliverable and money facts of the sample world', async () => {
    const menu = await db.get<{ rounds_used: number; rounds_agreed: number; state: string }>(
      "SELECT rounds_used, rounds_agreed, state FROM deliverables WHERE name = 'Menu system'",
    )
    expect(menu).toEqual({ rounds_used: 3, rounds_agreed: 2, state: 'changes_requested' })
    const monthly = await db.all<{ code: string }>('SELECT code FROM projects WHERE agreed_monthly = 1')
    expect(monthly.map((r) => r.code)).toEqual(['SD-26-012'])
    expect(await count('SELECT 1 FROM deliverables')).toBe(29)
    expect(await count('SELECT 1 FROM milestones')).toBe(7)
    expect(await count('SELECT 1 FROM links')).toBe(4)
    // every state change has an event, and the last event of a Deliverable agrees with its state
    const off = await count(
      `SELECT d.id FROM deliverables d WHERE d.state <> 'not_started'
          AND (SELECT to_state FROM deliverable_events e WHERE e.deliverable_id = d.id ORDER BY at DESC LIMIT 1) IS DISTINCT FROM d.state`,
    )
    expect(off).toBe(0)
  })

  it('writes the sample-world task detail and the stage move on the Dashboard', async () => {
    expect(await count("SELECT 1 FROM tasks WHERE parent_id IS NOT NULL")).toBe(4)
    expect(await count('SELECT 1 FROM task_comments')).toBe(3)
    expect(await count('SELECT 1 FROM task_blocks')).toBe(1)
    const move = await db.get<{ user_name: string; kind: string; at: string; detail: string; old_value: string; new_value: string; subject_type: string; client_id: string }>(
      "SELECT user_name, kind, at, detail, old_value, new_value, subject_type, client_id FROM activity WHERE what = 'Moved the Stage'",
    )
    expect(move?.user_name).toBe('Meera Pillai')
    expect(move?.kind).toBe('stage')
    expect(move).toMatchObject({ detail: 'Website', old_value: 'Wireframes', new_value: 'Design', subject_type: 'workstream' })
    expect(move?.client_id).toBe((await db.get<{ id: string }>("SELECT id FROM clients WHERE name = 'Aranya Living'"))!.id)
    expect(new Date(move?.at as string).toISOString()).toBe(new Date(`${TODAY}T09:42:00+05:30`).toISOString())
  })

  it('writes 18 activity rows, each on a Client but the one that adds a person', async () => {
    expect(await count('SELECT 1 FROM activity')).toBe(18)
    expect(await count('SELECT 1 FROM activity WHERE client_id IS NULL')).toBe(1)
    expect(await count("SELECT 1 FROM activity WHERE client_id IS NULL AND what = 'Added a person'")).toBe(1)
  })

  it('lists the 10 signed-in people with long passwords in accounts.json (mode 0600)', async () => {
    const file = join(temp.dir, 'accounts.json')
    const { people } = JSON.parse(readFileSync(file, 'utf8')) as { people: { name: string; email: string; level: string; password: string }[] }
    expect(people).toHaveLength(10)
    expect(people.every((p) => p.password.length >= 12)).toBe(true)
    expect(people.some((p) => p.name === 'Aditi Bose')).toBe(false)
    expect(people.map((p) => p.email)).toContain('ishaan@sthyradigital.example')
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })

  it('adds nothing when prepare runs again', async () => {
    const { prepare } = await import('@/lib/schema')
    const tables = await db.all<{ name: string }>("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")
    const sizes = async () => {
      const out: Record<string, number> = {}
      for (const t of tables) out[t.name] = await count(`SELECT 1 FROM ${t.name}`)
      return out
    }
    const before = await sizes()
    const sql = postgres(process.env.DATABASE_URL as string, { prepare: false, max: 1 })
    try {
      await prepare(sql)
    } finally {
      await sql.end()
    }
    expect(await sizes()).toEqual(before)
  })
})
