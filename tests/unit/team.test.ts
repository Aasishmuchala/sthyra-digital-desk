// lib/team.ts: the directory and the workload, on the test world.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'
import type { World } from './helpers/world'

const temp = useTempDb('ddesk_uteam')
const db = await import('@/lib/db')
const team = await import('@/lib/team')

let w: World
const ON = '2026-11-10'
const task = (title: string, assignee: string, due: string | null, extra: Record<string, string | number | null> = {}) =>
  put('tasks', {
    id: db.newId(), project_id: w.A.id, workstream_id: w.A.workstream, title, assignee_id: assignee, due_on: due,
    created_by: w.manager.id, created_at: '2026-11-02T04:30:00.000Z', ...extra,
  })

beforeAll(async () => {
  const { makeWorld } = await import('./helpers/world')
  w = await makeWorld()
  await put('user_departments', { user_id: w.memberA.id, department: 'creative' })
  await put('reset_tokens', { id: 'tok1', user_id: w.memberA.id, kind: 'invite', created_at: '2026-11-05T10:00:00.000Z', expires_at: '2026-11-12T10:00:00.000Z' })
  await db.run("UPDATE users SET last_sign_in_at = '2026-11-06T00:00:00Z' WHERE id = ?", w.memberB.id)
  await db.run('UPDATE users SET job = ?, phone = ? WHERE id = ?', 'Designer', '98450 12345', w.memberA.id)
  // memberA: the world's task is due 13 Nov. Add: overdue, due today, due in 6 days, due in 7 days, undated, done, archived.
  await task('Overdue', w.memberA.id, '2026-11-09')
  await task('Today', w.memberA.id, ON)
  await task('Day six', w.memberA.id, '2026-11-16')
  await task('Day seven', w.memberA.id, '2026-11-17')
  await task('Undated', w.memberA.id, null)
  await task('Finished', w.memberA.id, '2026-11-09', { state: 'done' })
  await task('Archived', w.memberA.id, '2026-11-09', { archived_at: '2026-11-03T00:00:00Z' })
})
afterAll(() => temp.done())

describe('directory', () => {
  it('lists active Admins, Managers and Members by name, for every internal Level', async () => {
    for (const v of [w.admin, w.manager, w.memberA]) {
      const d = await team.directory(v)
      expect(d.map((p) => p.name)).toEqual(['Arjun Member', 'Asha Admin', 'Bela Member', 'Meera Manager', 'Omar Outsider'])
    }
    expect(await team.directory(w.clientLevel)).toEqual([])
  })

  it('shows all Project codes to a Manager and only shared ones to a Member', async () => {
    const forManager = await team.directory(w.manager)
    expect(forManager.find((p) => p.id === w.memberB.id)?.projects).toEqual(['SD-26-002'])
    const forA = await team.directory(w.memberA)
    expect(forA.find((p) => p.id === w.memberB.id)?.projects).toEqual([])
    expect(forA.find((p) => p.id === w.memberA.id)?.projects).toEqual(['SD-26-001'])
  })

  it('carries profile, Departments, pending and the invite date', async () => {
    const a = (await team.directory(w.admin)).find((p) => p.id === w.memberA.id)!
    expect(a).toMatchObject({ level: 'member', job: 'Designer', phone: '98450 12345', departments: ['creative'], pending: true, invited_on: '2026-11-05' })
    const b = (await team.directory(w.admin)).find((p) => p.id === w.memberB.id)!
    expect(b.pending).toBe(false)
  })

  it('dates an invite by its India day: one sent at 2:00 am India time is that day, not the UTC day before', async () => {
    await put('reset_tokens', { id: 'tok2', user_id: w.memberB.id, kind: 'invite', created_at: '2026-11-07T20:30:00.000Z', expires_at: '2026-11-14T20:30:00.000Z' })
    try {
      const b = (await team.directory(w.admin)).find((p) => p.id === w.memberB.id)!
      expect(b.invited_on).toBe('2026-11-08')
    } finally {
      await db.run("DELETE FROM reset_tokens WHERE id = 'tok2'")
    }
  })

  it('is pending only with an unused invite, and lists Active Projects and who manages them', async () => {
    const dir = async () => (await team.directory(w.admin)).find((p) => p.id === w.memberA.id)!
    await db.run("UPDATE reset_tokens SET used_at = '2026-11-06T00:00:00Z' WHERE id = 'tok1'")
    expect((await dir()).pending).toBe(false)
    await db.run('UPDATE reset_tokens SET used_at = NULL WHERE id = ?', 'tok1')
    expect((await dir()).pending).toBe(true)
    const m = (await team.directory(w.admin)).find((p) => p.id === w.manager.id)!
    expect(m.manages).toEqual(['SD-26-001', 'SD-26-002'])
    await db.run("UPDATE projects SET status = 'paused' WHERE id = ?", w.A.id)
    const after = (await team.directory(w.admin)).find((p) => p.id === w.manager.id)!
    expect(after.projects).not.toContain('SD-26-001')
    expect(after.manages).not.toContain('SD-26-001')
    await db.run("UPDATE projects SET status = 'active' WHERE id = ?", w.A.id)
  })
})

describe('workload', () => {
  it('counts open, overdue and this week for memberA', async () => {
    const [a] = await team.workload(w.manager, w.memberA.id, ON)
    expect(a.tasks.map((t) => t.title)).toEqual(['Overdue', 'Today', 'Gather references for Kaveri Heights identity', 'Day six', 'Day seven', 'Undated'])
    expect(a).toMatchObject({ open: 6, overdue: 1, dueThisWeek: 3 })
    expect(a.tasks[0]).toMatchObject({ project_code: 'SD-26-001', project_name: 'Kaveri Heights identity', state: 'todo', priority: 'normal' })
  })

  it('a Manager sees every active person; the world has memberA.open = 1 before extra tasks', async () => {
    const all = await team.workload(w.manager, undefined, ON)
    expect(all.map((x) => x.user.name)).toEqual(['Arjun Member', 'Asha Admin', 'Bela Member', 'Meera Manager', 'Omar Outsider'])
    expect(all.find((x) => x.user.id === w.memberB.id)?.open).toBe(1)
    expect(all.find((x) => x.user.id === w.outsider.id)?.open).toBe(0)
  })

  it('a Member sees only themselves', async () => {
    expect(await team.workload(w.memberA, w.memberB.id, ON)).toEqual([])
    expect((await team.workload(w.memberA, undefined, ON)).map((x) => x.user.id)).toEqual([w.memberA.id])
    expect((await team.workload(w.memberA, w.memberA.id, ON))[0].open).toBe(6)
    expect(await team.workload(w.clientLevel, undefined, ON)).toEqual([])
  })

  it('a Member taken off a Project no longer sees its tasks in their own workload; a Manager still does', async () => {
    const tasks = await import('@/lib/tasks')
    const { removeMember } = await import('@/lib/projects')
    expect(await tasks.setTaskState(w.manager, w.B.task, 'done')).toEqual({ ok: true, data: null })
    expect(await removeMember(w.manager, w.B.id, w.memberB.id)).toEqual({ ok: true, data: null })
    expect(await tasks.setTaskState(w.manager, w.B.task, 'in_progress')).toEqual({ ok: true, data: null })
    const [own] = await team.workload(w.memberB, undefined, ON)
    expect(own.tasks).toEqual([])
    expect(own.open).toBe(0)
    expect((await team.workload(w.manager, w.memberB.id, ON))[0].tasks.map((t) => t.id)).toEqual([w.B.task])
  })

  it('a task on an archived Workstream is not counted for anyone', async () => {
    const ws = await put('workstreams', {
      id: db.newId(), project_id: w.A.id, category: 'social_media', kind: 'fixed', archived_at: '2026-11-03T00:00:00Z', created_at: '2026-11-02T04:30:00.000Z',
    })
    await task('On an archived workstream', w.memberA.id, ON, { workstream_id: ws })
    for (const v of [w.manager, w.memberA]) {
      const [a] = await team.workload(v, w.memberA.id, ON)
      expect(a.tasks.map((t) => t.title)).not.toContain('On an archived workstream')
      expect(a.open).toBe(6)
    }
  })

  it('leaves out tasks on Completed or archived Projects', async () => {
    await db.run("UPDATE projects SET status = 'completed' WHERE id = ?", w.A.id)
    expect((await team.workload(w.manager, w.memberA.id, ON))[0].open).toBe(0)
    await db.run("UPDATE projects SET status = 'paused' WHERE id = ?", w.A.id)
    expect((await team.workload(w.manager, w.memberA.id, ON))[0].open).toBe(6)
    await db.run("UPDATE projects SET archived_at = '2026-11-09T00:00:00Z' WHERE id = ?", w.A.id)
    expect((await team.workload(w.manager, w.memberA.id, ON))[0].open).toBe(0)
  })
})
