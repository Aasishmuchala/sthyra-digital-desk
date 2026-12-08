// lib/search.ts on the test world: which 20 tasks a search lists when more than 20 match. Open tasks of Active and
// Paused Projects come first, then the latest due date first, undated last; Done tasks and closed Projects' tasks after.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { put, useTempDb } from './helpers/tempdb'
import type { World } from './helpers/world'

// lib/search.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_usearch')
const { search } = await import('@/lib/search')
const { newId, run } = await import('@/lib/db')
const { makeWorld } = await import('./helpers/world')

const AT = '2026-11-02T04:30:00.000Z'
let w: World

beforeAll(async () => {
  w = await makeWorld()
})

afterAll(async () => {
  await temp.done()
})

/** One task called `title` on Project `on` ('A' or 'B'). */
const task = (on: 'A' | 'B', title: string, dueOn: string | null, state = 'todo') =>
  put('tasks', {
    id: newId(), project_id: w[on].id, workstream_id: w[on].workstream, title, due_on: dueOn, state,
    done_at: state === 'done' ? AT : null, created_by: w.manager.id, created_at: AT,
  })

describe('search: tasks', () => {
  it('T6a: with more than 20 matches, the open tasks of live Projects come first, latest due first, undated last', async () => {
    // Twenty Done "Monthly report"s from earlier months, with the earliest due dates of all.
    const done: string[] = []
    for (let i = 1; i <= 20; i++) done.push(await task('A', 'Monthly report', `2026-${String(Math.ceil(i / 2)).padStart(2, '0')}-${String(i).padStart(2, '0')}`, 'done'))
    const undated = await task('A', 'Monthly report', null)
    const december = await task('A', 'Monthly report', '2026-12-05')
    const january = await task('A', 'Monthly report', '2027-01-05')
    const onClosed = await task('B', 'Monthly report', '2026-12-20')
    await run("UPDATE projects SET status = 'completed' WHERE id = ?", w.B.id)
    try {
      const hits = (await search(w.manager, 'monthly report')).tasks.map((t) => t.id)
      expect(hits).toHaveLength(20)
      expect(hits.slice(0, 3)).toEqual([january, december, undated])
      // Then the rest, latest due first: the closed Project's open task, then the Done ones from the latest down.
      expect(hits[3]).toBe(onClosed)
      expect(hits.slice(4)).toEqual([...done].reverse().slice(0, 16))
    } finally {
      await run("UPDATE projects SET status = 'active' WHERE id = ?", w.B.id)
    }
  })
})
