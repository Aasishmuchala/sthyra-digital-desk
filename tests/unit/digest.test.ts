// lib/jobs/digest.ts: who gets the morning email, its wording, the 15-line cap and the once-a-day rule.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'
import type { World } from './helpers/world'

const temp = useTempDb('ddesk_udigest')
const { sendMorningDigest } = await import('@/lib/jobs/digest')
const { all, get, newId, run } = await import('@/lib/db')
const { makeWorld } = await import('./helpers/world')

const ON = '2027-03-10'
let w: World

type Mail = { to_email: string; subject: string; text: string; kind: string }
const mails = () => all<Mail>("SELECT to_email, subject, text, kind FROM outbox WHERE kind = 'digest' ORDER BY at, id")
const notices = (userId: string) => all<{ title: string; href: string; kind: string }>("SELECT title, href, kind FROM notices WHERE user_id = ? AND kind = 'digest'", userId)
const reset = async () => {
  await run('DELETE FROM digest_runs')
  await run("DELETE FROM outbox WHERE kind = 'digest'")
  await run("DELETE FROM notices WHERE kind = 'digest'")
}
async function addTask(p: { id: string; workstream: string }, who: string, title: string, due: string | null, extra: Record<string, string | number | null> = {}) {
  return put('tasks', { id: newId(), project_id: p.id, workstream_id: p.workstream, title, assignee_id: who, due_on: due, created_by: who, created_at: '2026-11-02T04:30:00.000Z', ...extra })
}

beforeAll(async () => {
  w = await makeWorld()
  // The world's own task is overdue; the tests set their own dates.
  await run('UPDATE tasks SET due_on = NULL')
})
afterAll(async () => {
  await temp.done()
})

describe('the morning digest', () => {
  it('one due today and two overdue: one email, one notice, once a day, again the next day', async () => {
    await addTask(w.A, w.memberA.id, 'Send logo options', ON)
    await addTask(w.A, w.memberA.id, 'Collect feedback', '2026-11-12')
    await addTask(w.A, w.memberA.id, 'Book photographer', '2027-03-01')

    expect(await sendMorningDigest(ON)).toEqual({ sent: 1 })
    const [mail, ...rest] = await mails()
    expect(rest).toEqual([])
    expect(mail.to_email).toBe(w.memberA.email)
    expect(mail.subject).toBe('Your tasks for Wed 10 Mar: 1 due today, 2 overdue')
    expect(mail.subject).toContain('1 due today, 2 overdue')
    expect(mail.text).toContain('Due today:\nSend logo options · Kaveri Heights identity')
    expect(mail.text).toContain('Overdue:\nCollect feedback · Kaveri Heights identity · was due 12 Nov 2026\nBook photographer · Kaveri Heights identity · was due 1 Mar 2027')
    expect(mail.text).toContain('Open my tasks')
    expect(mail.text).toContain('/tasks?who=me')
    expect(await notices(w.memberA.id)).toEqual([{ kind: 'digest', title: mail.subject, href: '/tasks?who=me' }])

    expect(await sendMorningDigest(ON)).toEqual({ sent: 0 })
    expect(await mails()).toHaveLength(1)
    expect(await sendMorningDigest('2027-03-11')).toEqual({ sent: 1 })
    expect(await mails()).toHaveLength(2)
  })

  it('the subject is the same whatever the time zone: weekday and date come from the text', async () => {
    await reset()
    expect(await sendMorningDigest('2026-12-08')).toEqual({ sent: 1 })
    expect((await mails())[0].subject).toBe('Your tasks for Tue 8 Dec: 0 due today, 1 overdue')
  })

  it('sends nothing for digest = 0, an inactive person, Done, archived, Paused Project or a future date', async () => {
    await reset()
    await run('UPDATE tasks SET due_on = NULL')
    await run('UPDATE users SET digest = 0 WHERE id = ?', w.memberA.id)
    await addTask(w.A, w.memberA.id, 'Switched off', ON)
    await addTask(w.B, w.inactive.id, 'Not active', ON)
    await addTask(w.B, w.memberB.id, 'Finished', ON, { state: 'done', done_at: '2027-03-09T10:00:00.000Z' })
    await addTask(w.B, w.memberB.id, 'Shelved', ON, { archived_at: '2027-03-09T10:00:00.000Z' })
    await addTask(w.B, w.memberB.id, 'Later', '2027-03-12')
    await addTask(w.B, w.memberB.id, 'No date', null)
    expect(await sendMorningDigest(ON)).toEqual({ sent: 0 })

    await run("UPDATE projects SET status = 'paused' WHERE id = ?", w.B.id)
    await addTask(w.B, w.memberB.id, 'On a paused project', ON)
    expect(await sendMorningDigest(ON)).toEqual({ sent: 0 })
    expect(await mails()).toEqual([])
    expect(await get('SELECT 1 FROM notices WHERE kind = ?', 'digest')).toBeUndefined()
    await run("UPDATE projects SET status = 'active' WHERE id = ?", w.B.id)
    await run('UPDATE users SET digest = 1 WHERE id = ?', w.memberA.id)
  })

  it('lists at most 15 lines each, then "and <k> more"', async () => {
    await reset()
    await run('UPDATE tasks SET due_on = NULL')
    for (let i = 1; i <= 17; i++) await addTask(w.A, w.memberA.id, `Today ${String(i).padStart(2, '0')}`, ON)
    for (let i = 1; i <= 15; i++) await addTask(w.A, w.memberA.id, `Late ${String(i).padStart(2, '0')}`, '2027-03-01')
    expect(await sendMorningDigest(ON)).toEqual({ sent: 1 })
    const { subject, text } = (await mails())[0]
    expect(subject).toBe('Your tasks for Wed 10 Mar: 17 due today, 15 overdue')
    expect(text).toContain('Today 15 · Kaveri Heights identity\nand 2 more')
    expect(text).not.toContain('Today 16')
    expect(text).toContain('Late 15 · Kaveri Heights identity · was due 1 Mar 2027')
    expect(text).not.toMatch(/Late 15[^\n]*\nand/)
  })

  it('leaves out a task of a Project the person was taken off, and a task of an archived Workstream', async () => {
    await reset()
    await run('UPDATE tasks SET due_on = NULL')
    const tasks = await import('@/lib/tasks')
    const { removeMember } = await import('@/lib/projects')
    await run("UPDATE tasks SET state = 'done' WHERE assignee_id = ?", w.memberB.id)
    expect(await removeMember(w.manager, w.B.id, w.memberB.id)).toEqual({ ok: true, data: null })
    expect(await tasks.setTaskState(w.manager, w.B.task, 'in_progress')).toEqual({ ok: true, data: null })
    await run('UPDATE tasks SET due_on = ? WHERE id = ?', ON, w.B.task)

    const ws = await put('workstreams', {
      id: newId(), project_id: w.A.id, category: 'social_media', kind: 'fixed', archived_at: '2027-03-01T00:00:00.000Z', created_at: '2026-11-02T04:30:00.000Z',
    })
    await addTask({ id: w.A.id, workstream: ws }, w.memberA.id, 'On an archived workstream', ON)

    expect(await sendMorningDigest(ON)).toEqual({ sent: 0 })
    expect(await mails()).toEqual([])
    expect(await notices(w.memberB.id)).toEqual([])
    expect(await notices(w.memberA.id)).toEqual([])
  })
})
