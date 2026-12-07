// lib/tasks.ts reads on the seeded demo desk: the board's two sets, the new-task dialog's choices, the panel's names.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'
import type { User } from '@/lib/types'

let temp: { dir: string; done: () => Promise<void> }
let db: typeof import('@/lib/db')
let tk: typeof import('@/lib/tasks')
let fmt: typeof import('@/lib/format')
let ishaan: User
let zoya: User
let TODAY: string

const person = async (name: string): Promise<User> => {
  const u = await db.get<User>('SELECT id, email, name, level, job, theme, active, client_id FROM users WHERE name = ?', name)
  if (!u) throw new Error(`no ${name}`)
  return u
}
const taskId = async (title: string): Promise<string> => (await db.get<{ id: string }>('SELECT id FROM tasks WHERE title = ?', title))!.id

beforeAll(async () => {
  temp = useTempDb('ddesk_utasksdemo')
  process.env.DESK_DEMO = '1' // before the first import: the demo desk is seeded when the tables are made
  db = await import('@/lib/db')
  tk = await import('@/lib/tasks')
  fmt = await import('@/lib/format')
  await db.get('SELECT 1 AS one')
  TODAY = fmt.today()
  ishaan = await person('Ishaan Rao')
  zoya = await person('Zoya Fernandes')
}, 120_000)

afterAll(async () => {
  await temp.done()
})

describe('the board: two sets', () => {
  it("'soon' is the open tasks due by today + 7, overdue included, by plain SQL", async () => {
    const rows = await tk.listTasks(ishaan, { due: 'soon' })
    const sql = await db.all<{ id: string }>(
      `SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id JOIN workstreams w ON w.id = t.workstream_id
        WHERE t.archived_at IS NULL AND p.archived_at IS NULL AND w.archived_at IS NULL AND p.status IN ('active', 'paused')
          AND (t.parent_id IS NULL OR t.assignee_id IS NOT NULL) AND t.state <> 'done' AND t.due_on <= ?`,
      fmt.addDays(TODAY, 7),
    )
    expect(rows.map((r) => r.id).sort()).toEqual(sql.map((r) => r.id).sort())
    expect(rows.length).toBeGreaterThan(0)
    const overdue = await tk.listTasks(ishaan, { due: 'overdue' })
    expect(overdue).toHaveLength(3)
    for (const o of overdue) expect(rows.map((r) => r.id)).toContain(o.id)
    expect(rows.every((r) => r.due_on !== null)).toBe(true)
  })

  it("state 'done' lists Done tasks without includeDone", async () => {
    const rows = await tk.listTasks(ishaan, { state: 'done' })
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.state === 'done')).toBe(true)
  })

  it('doneSince leaves out older Done tasks and keeps every open one', async () => {
    const open = await tk.listTasks(ishaan)
    const since = fmt.addDays(TODAY, -7)
    const rows = await tk.listTasks(ishaan, { includeDone: true, doneSince: since })
    const have = new Set(rows.map((r) => r.id))
    for (const r of open) expect(have.has(r.id)).toBe(true)
    for (const r of rows.filter((x) => x.state === 'done')) expect(fmt.dayOf(r.done_at)! >= since).toBe(true)
    const all = await tk.listTasks(ishaan, { includeDone: true })
    const older = all.filter((r) => r.state === 'done' && fmt.dayOf(r.done_at)! < since)
    for (const r of older) expect(have.has(r.id)).toBe(false)
    // a far-future cut leaves out every Done task
    const none = await tk.listTasks(ishaan, { includeDone: true, doneSince: fmt.addDays(TODAY, 400) })
    expect(none.some((r) => r.state === 'done')).toBe(false)
    expect(none).toHaveLength(open.length)
  })
})

describe('the rows', () => {
  it('counts the blockers and names the reviewer', async () => {
    const rows = await tk.listTasks(ishaan)
    const cross = rows.find((r) => r.title === 'Cross-browser check on Safari and Firefox')!
    expect(cross).toMatchObject({ blocked: true, blocked_by_count: 1 })
    for (const r of rows) expect(r.blocked).toBe(r.blocked_by_count > 0)
    const review = rows.filter((r) => r.state === 'in_review' && r.reviewer_id)
    expect(review.length).toBeGreaterThan(0)
    for (const r of review) expect(r.reviewer_name).toEqual(expect.any(String))
    expect(rows.find((r) => r.title === 'Reel 03 edit')!.reviewer_name).toBe('Meera Pillai')
  })
})

describe('the task panel', () => {
  it("Ishaan: four subtasks, each movable, and a subtask can be added; the names come through", async () => {
    const d = (await tk.taskDetail(ishaan, await taskId('Fix form validation on the enquiry page')))!
    expect(d.subtasks).toHaveLength(4)
    expect(d.subtasks.every((s) => s.can_state)).toBe(true)
    expect(d.can.subtask).toBe(true)
    expect(d.task.created_by_name).toBe('Meera Pillai')
    expect(d.task.stage_name).toEqual(expect.any(String))
    expect(d.task.deliverable_name).toEqual(expect.any(String))
  })

  it("Zoya: a subtask can be added under her own task, not under someone else's, whose subtasks she cannot move", async () => {
    const mine = (await tk.taskDetail(zoya, await taskId('Illustrations for the brand pattern')))!
    expect(mine.can.subtask).toBe(true)
    const other = await db.get<{ id: string }>(
      `SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id
        WHERE p.code = 'SD-26-011' AND t.parent_id IS NULL AND t.assignee_id <> ? AND t.archived_at IS NULL ORDER BY t.title LIMIT 1`,
      zoya.id,
    )
    const d = (await tk.taskDetail(zoya, other!.id))!
    expect(d.can.subtask).toBe(false)
    // subtasks under a task of hers belong to her; under others' tasks none is hers
    for (const s of d.subtasks) expect(s.can_state).toBe(s.assignee_id === zoya.id)
    // her own can_state follows setTaskState: a subtask assigned to her is hers to move
    const [{ n }] = await db.all<{ n: number }>("SELECT count(*)::int AS n FROM tasks WHERE parent_id IS NOT NULL AND assignee_id IS NULL")
    expect(n).toBeGreaterThan(0)
  })

  it('a Member cannot see another Project\'s panel at all', async () => {
    expect(await tk.taskDetail(zoya, await taskId('Fix form validation on the enquiry page'))).toBeNull()
  })
})

describe('taskFormOptions', () => {
  it("SD-26-011: four Workstreams (only Social Media has a Cycle), people on the Project first, nothing Delivered", async () => {
    const o = (await tk.taskFormOptions(ishaan, 'SD-26-011'))!
    expect(o.project).toMatchObject({ code: 'SD-26-011', owner_name: 'Meera Pillai' })
    expect(o.workstreams).toHaveLength(4)
    for (const w of o.workstreams) expect(w.cycle_id !== null).toBe(w.category === 'social_media')
    expect(o.deliverables.length).toBeGreaterThan(0)
    expect(o.deliverables.some((d) => d.state === 'delivered')).toBe(false)
    const flags = o.people.map((p) => p.on_project)
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)))
    expect(flags.some(Boolean) && flags.some((f) => !f)).toBe(true)
    expect(o.reviewers.map((r) => r.name).sort()).toEqual(['Ishaan Rao', 'Kabir Sethi', 'Meera Pillai'])
    expect(o.tasks.every((t) => t.state !== 'done')).toBe(true)
    const titles = o.tasks.map((t) => t.title.toLowerCase())
    expect(titles).toEqual([...titles].sort())
  })

  it('a Member gets only themselves, and nothing for a Project they are not on', async () => {
    const o = (await tk.taskFormOptions(zoya, 'SD-26-011'))!
    expect(o.people.map((p) => p.name)).toEqual(['Zoya Fernandes'])
    expect(await tk.taskFormOptions(zoya, 'SD-26-009')).toBeNull()
    expect(await tk.taskFormOptions(ishaan, 'SD-26-999')).toBeNull()
  })
})
