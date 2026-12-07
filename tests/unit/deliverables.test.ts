// lib/deliverables.ts on the test world: the state rules by Level, how Revision rounds are counted, the history, the
// reads, and every operation's refusals.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb, put } from './helpers/tempdb'
import type { World } from './helpers/world'
import { DELIVERABLE_STATES, type DeliverableState } from '@/lib/domain'

// lib/deliverables.ts imports lib/db.ts, which reads DATABASE_URL when first imported: the scratch database comes first.
const temp = useTempDb('ddesk_udeliverables')
const dl = await import('@/lib/deliverables')
const links = await import('@/lib/links')
const { all, get, newId, run } = await import('@/lib/db')
const { makeWorld } = await import('./helpers/world')

const DENIED = { ok: false, error: 'You cannot do that.' }
const MISSING = { ok: false, error: 'That was not found.' }
const NOT_CLIENT = { ok: false, error: 'A deliverable can only go to Changes requested from With client.' }
let w: World

beforeAll(async () => {
  w = await makeWorld()
})
afterAll(async () => {
  await temp.done()
})

/** A fresh Deliverable on Project A (or B), made by the Manager. */
async function fresh(project: 'A' | 'B' = 'A', input: Partial<Parameters<typeof dl.addDeliverable>[2]> = {}): Promise<string> {
  const made = await dl.addDeliverable(w.manager, w[project].workstream, { name: 'Brand film', ...input })
  if (!made.ok) throw new Error(made.error)
  return made.data.id
}
const row = (id: string) => get<{ state: string; rounds_used: number; rounds_agreed: number; approved_on: string | null; delivered_on: string | null; state_changed_at: string | null }>('SELECT * FROM deliverables WHERE id = ?', id)
const used = async (id: string) => (await row(id))!.rounds_used
const move = async (id: string, ...states: DeliverableState[]) => {
  let last: Awaited<ReturnType<typeof dl.setDeliverableState>> | undefined
  for (const s of states) {
    last = await dl.setDeliverableState(w.manager, id, s)
    if (!last.ok) throw new Error(`${s}: ${last.error}`)
  }
  return last!
}
const setRaw = (id: string, state: DeliverableState) => run('UPDATE deliverables SET state = ? WHERE id = ?', state, id)

describe('Revision rounds', () => {
  it('counts one round each time the Client sends it back, and says when it is Out of scope', async () => {
    const id = await fresh() // 2 rounds agreed
    expect((await row(id))!.rounds_agreed).toBe(2)
    await move(id, 'in_progress', 'internal_review', 'with_client')
    expect(await dl.setDeliverableState(w.manager, id, 'changes_requested')).toEqual({ ok: true, data: { outOfScope: false } })
    expect(await used(id)).toBe(1)

    await move(id, 'in_progress', 'with_client')
    expect(await dl.setDeliverableState(w.manager, id, 'changes_requested')).toEqual({ ok: true, data: { outOfScope: false } })
    expect(await used(id)).toBe(2)

    await move(id, 'in_progress', 'with_client')
    expect(await dl.setDeliverableState(w.manager, id, 'changes_requested')).toEqual({ ok: true, data: { outOfScope: true } })
    expect(await used(id)).toBe(3)
    const [listed] = (await dl.listDeliverables(w.manager, { projectId: w.A.id })).filter((d) => d.id === id)
    expect(listed.out_of_scope).toBe(true)
  })

  it('leaves the count alone when it goes back from Internal review', async () => {
    const id = await fresh()
    await move(id, 'in_progress', 'internal_review', 'in_progress')
    expect(await used(id)).toBe(0)
  })

  it('refuses Changes requested from anywhere but With client, whoever asks', async () => {
    const id = await fresh()
    await move(id, 'in_progress')
    expect(await dl.setDeliverableState(w.manager, id, 'changes_requested')).toEqual(NOT_CLIENT)
    expect(await dl.setDeliverableState(w.admin, id, 'changes_requested')).toEqual(NOT_CLIENT)
    expect(await used(id)).toBe(0)
    expect((await row(id))!.state).toBe('in_progress')
  })

  it('changes rounds_used only on With client to Changes requested, for every other pair of states', async () => {
    for (const from of DELIVERABLE_STATES) {
      for (const to of DELIVERABLE_STATES) {
        if (to === from) continue // the same state again is a no-op
        const id = await fresh()
        await setRaw(id, from)
        const result = await dl.setDeliverableState(w.admin, id, to)
        const expected = from === 'with_client' && to === 'changes_requested' ? 1 : 0
        if (to === 'changes_requested' && from !== 'with_client') expect(result, `${from} to ${to}`).toEqual(NOT_CLIENT)
        else expect(result.ok, `${from} to ${to}`).toBe(true)
        expect(await used(id), `${from} to ${to}`).toBe(expected)
      }
    }
  })

  it('answers ok and writes nothing for the same state again', async () => {
    const id = await fresh()
    await move(id, 'in_progress')
    const before = await all('SELECT * FROM deliverable_events WHERE deliverable_id = ?', id)
    expect(await dl.setDeliverableState(w.manager, id, 'in_progress')).toEqual({ ok: true, data: { outOfScope: false } })
    expect(await all('SELECT * FROM deliverable_events WHERE deliverable_id = ?', id)).toHaveLength(before.length)
  })

  it('takes a hand correction of the count, audited, and the rounds agreed', async () => {
    const id = await fresh()
    expect(await dl.updateDeliverable(w.manager, id, { roundsUsed: 3, roundsAgreed: 4 })).toEqual({ ok: true, data: null })
    expect(await used(id)).toBe(3)
    const rows = await all<{ what: string; old_value: string; new_value: string }>(
      "SELECT what, old_value, new_value FROM activity WHERE subject_id = ? AND kind = 'deliverable_state' ORDER BY what",
      id,
    )
    expect(rows.map((r) => [r.what, r.old_value, r.new_value])).toEqual([
      ['Changed the rounds agreed', '2', '4'],
      ['Corrected the rounds used', '0', '3'],
    ])
    expect(await dl.updateDeliverable(w.manager, id, { roundsAgreed: 21 })).toEqual({ ok: false, error: 'Rounds must be a whole number from 0 to 20.' })
    expect(await dl.updateDeliverable(w.manager, id, { roundsAgreed: 1.5 })).toEqual({ ok: false, error: 'Rounds must be a whole number from 0 to 20.' })
  })
})

describe('History and dates', () => {
  it('writes one event and one activity row per change, with the round after it', async () => {
    const id = await fresh()
    await move(id, 'in_progress', 'internal_review', 'with_client')
    await dl.setDeliverableState(w.manager, id, 'changes_requested', 'Wants a warmer grade')
    const events = await all<{ from_state: string; to_state: string; round: number; user_id: string; user_name: string; note: string | null }>(
      'SELECT * FROM deliverable_events WHERE deliverable_id = ? ORDER BY at, id',
      id,
    )
    expect(events).toHaveLength(4)
    expect(events.map((e) => e.to_state).sort()).toEqual(['changes_requested', 'in_progress', 'internal_review', 'with_client'])
    const last = events.find((e) => e.to_state === 'changes_requested')!
    expect(last).toMatchObject({ from_state: 'with_client', round: 1, user_id: w.manager.id, user_name: w.manager.name, note: 'Wants a warmer grade' })
    expect(events.find((e) => e.to_state === 'in_progress')).toMatchObject({ from_state: 'not_started', round: 0 })
    const acts = await all<{ old_value: string; new_value: string }>(
      "SELECT old_value, new_value FROM activity WHERE subject_id = ? AND kind = 'deliverable_state'",
      id,
    )
    expect(acts).toHaveLength(4)
    expect(acts.find((a) => a.new_value === 'Changes requested')).toMatchObject({ old_value: 'With client' })
  })

  it('dates Approved and Delivered, and clears the delivery date on leaving Delivered', async () => {
    const id = await fresh()
    await dl.setDeliverableState(w.manager, id, 'approved', undefined, '2026-12-01')
    expect(await row(id)).toMatchObject({ approved_on: '2026-12-01', delivered_on: null })
    await dl.setDeliverableState(w.manager, id, 'delivered', undefined, '2026-12-03')
    expect(await row(id)).toMatchObject({ approved_on: '2026-12-01', delivered_on: '2026-12-03' })
    await dl.setDeliverableState(w.manager, id, 'in_progress')
    const r = (await row(id))!
    expect(r.delivered_on).toBeNull()
    expect(r.state_changed_at).toBeTruthy()
  })

  it('records due dates and owners as audited changes, in kinds dates and assignment', async () => {
    const id = await fresh()
    await dl.updateDeliverable(w.manager, id, { dueOn: '2026-12-20', ownerId: w.memberA.id })
    const kinds = await all<{ kind: string }>("SELECT kind FROM activity WHERE subject_id = ? ORDER BY kind", id)
    expect(kinds.map((k) => k.kind)).toEqual(['assignment', 'dates'])
    expect(await dl.updateDeliverable(w.manager, id, { dueOn: '20/12/2026' })).toEqual({ ok: false, error: 'Write the date as day, month and year.' })
  })
})

describe('as Member', () => {
  it('moves what they own as far as Internal review, and tells the Project owner', async () => {
    const id = w.A.deliverable
    expect((await dl.setDeliverableState(w.memberA, id, 'in_progress')).ok).toBe(true)
    const before = await all('SELECT * FROM notices WHERE user_id = ?', w.manager.id)
    expect(await dl.setDeliverableState(w.memberA, id, 'internal_review')).toEqual({ ok: true, data: { outOfScope: false } })
    const after = await all<{ kind: string; href: string }>('SELECT * FROM notices WHERE user_id = ?', w.manager.id)
    expect(after.length - before.length).toBe(1)
    expect(after.some((n) => n.kind === 'deliverable-review' && n.href.includes(id))).toBe(true)
    // Not to the Client, and not from Internal review to With client.
    expect(await dl.setDeliverableState(w.memberA, id, 'with_client')).toEqual(DENIED)
    expect(await dl.setDeliverableState(w.memberA, id, 'approved')).toEqual(DENIED)
    expect((await row(id))!.state).toBe('internal_review')
  })

  it('may not move what they do not work on, nor add, edit or archive', async () => {
    const mine = w.A.deliverable
    const other = await fresh('A')
    expect(await dl.setDeliverableState(w.memberA, other, 'in_progress')).toEqual(DENIED)
    expect(await dl.addDeliverable(w.memberA, w.A.workstream, { name: 'Nope' })).toEqual(DENIED)
    expect(await dl.updateDeliverable(w.memberA, mine, { name: 'Nope' })).toEqual(DENIED)
    expect(await dl.archiveDeliverable(w.memberA, mine)).toEqual(DENIED)
  })

  it('may not move it at all: "You cannot do that." comes before every other answer', async () => {
    const other = await fresh('A')
    await setRaw(other, 'in_progress')
    expect(await dl.setDeliverableState(w.memberA, other, 'in_progress')).toEqual(DENIED)
    expect(await dl.setDeliverableState(w.memberA, other, 'finished' as DeliverableState)).toEqual(DENIED)
    expect(await dl.setDeliverableState(w.memberA, other, 'changes_requested')).toEqual(DENIED)
    // A Member who works on it, and a Manager, get the operation's own answers.
    const mine = await fresh('A', { ownerId: w.memberA.id })
    await setRaw(mine, 'in_progress')
    for (const who of [w.memberA, w.manager]) {
      expect(await dl.setDeliverableState(who, mine, 'in_progress')).toEqual({ ok: true, data: { outOfScope: false } })
      expect(await dl.setDeliverableState(who, mine, 'finished' as DeliverableState)).toEqual({ ok: false, error: 'Choose a state from the list.' })
      expect(await dl.setDeliverableState(who, mine, 'changes_requested')).toEqual(NOT_CLIENT)
    }
    expect((await row(other))!.state).toBe('in_progress')
  })

  it('moves one through a task they hold, but not from With client', async () => {
    const other = await fresh('A')
    await put('tasks', { id: newId(), project_id: w.A.id, workstream_id: w.A.workstream, deliverable_id: other, title: 'Cut the film', assignee_id: w.memberA.id, created_by: w.manager.id, created_at: '2026-11-02T04:30:00.000Z' })
    expect((await dl.setDeliverableState(w.memberA, other, 'in_progress')).ok).toBe(true)
    await setRaw(other, 'with_client')
    expect(await dl.setDeliverableState(w.memberA, other, 'in_progress')).toEqual(DENIED)
    expect(await dl.setDeliverableState(w.memberA, other, 'changes_requested')).toEqual(DENIED)
    expect(await used(other)).toBe(0)
  })

  it("finds nothing on a Project they are not on, whatever they ask", async () => {
    const id = w.B.deliverable
    expect(await dl.setDeliverableState(w.memberA, id, 'in_progress')).toEqual(MISSING)
    expect(await dl.updateDeliverable(w.memberA, id, { name: 'x' })).toEqual(MISSING)
    expect(await dl.archiveDeliverable(w.memberA, id)).toEqual(MISSING)
    expect(await dl.addDeliverable(w.memberA, w.B.workstream, { name: 'x' })).toEqual(MISSING)
    expect(await dl.setDeliverableState(w.outsider, w.A.deliverable, 'in_progress')).toEqual(MISSING)
    expect(await dl.setDeliverableState(w.clientLevel, w.A.deliverable, 'in_progress')).toEqual(MISSING)
    expect(await dl.setDeliverableState(w.inactive, w.A.deliverable, 'in_progress')).toEqual(MISSING)
  })
})

describe('adding and changing', () => {
  it('adds with defaults, puts the owner on the Project, and refuses bad input', async () => {
    const id = await fresh('B', { ownerId: w.memberA.id, dueOn: '2026-12-30' })
    expect(await row(id)).toMatchObject({ rounds_agreed: 2, state: 'not_started' })
    expect(await get('SELECT 1 AS one FROM project_members WHERE project_id = ? AND user_id = ?', w.B.id, w.memberA.id)).toBeTruthy()
    expect((await dl.listDeliverables(w.memberA, { projectId: w.B.id })).some((d) => d.id === id)).toBe(true)
    expect(await dl.addDeliverable(w.manager, w.A.workstream, { name: '   ' })).toEqual({ ok: false, error: 'Give it a name of 1 to 120 characters.' })
    expect(await dl.addDeliverable(w.manager, w.A.workstream, { name: 'x', roundsAgreed: 21 })).toEqual({ ok: false, error: 'Rounds must be a whole number from 0 to 20.' })
    expect(await dl.addDeliverable(w.manager, w.A.workstream, { name: 'x', roundsAgreed: -1 })).toEqual({ ok: false, error: 'Rounds must be a whole number from 0 to 20.' })
    expect(await dl.addDeliverable(w.manager, w.A.workstream, { name: 'x', dueOn: 'soon' })).toEqual({ ok: false, error: 'Write the date as day, month and year.' })
    expect((await dl.addDeliverable(w.manager, w.A.workstream, { name: 'x', ownerId: w.clientLevel.id })).ok).toBe(false)
    expect((await dl.addDeliverable(w.manager, w.A.workstream, { name: 'x', ownerId: w.inactive.id })).ok).toBe(false)
    expect(await dl.addDeliverable(w.manager, w.A.workstream, { name: 'x', stageId: w.B.stages[0] })).toEqual(MISSING)
    expect(await dl.addDeliverable(w.manager, newId(), { name: 'x' })).toEqual(MISSING)
  })

  it('archives and restores, and hides the archived unless asked', async () => {
    const id = await fresh()
    expect(await dl.archiveDeliverable(w.manager, id)).toEqual({ ok: true, data: null })
    expect((await dl.listDeliverables(w.manager, { projectId: w.A.id })).some((d) => d.id === id)).toBe(false)
    expect((await dl.listDeliverables(w.manager, { projectId: w.A.id, archived: true })).some((d) => d.id === id)).toBe(true)
    expect(await dl.restoreDeliverable(w.manager, id)).toEqual({ ok: true, data: null })
    expect((await dl.listDeliverables(w.manager, { projectId: w.A.id })).some((d) => d.id === id)).toBe(true)
  })
})

describe('reads', () => {
  it('lists with owner, Stage, reviewer, Out of scope, Delayed and who may move it', async () => {
    const id = await fresh('A', { dueOn: '2026-11-01', ownerId: w.memberA.id, stageId: w.A.stages[1] })
    const mine = (await dl.listDeliverables(w.memberA, { projectId: w.A.id }, '2026-12-07')).find((d) => d.id === id)!
    expect(mine).toMatchObject({ owner_name: w.memberA.name, review_for: w.manager.name, delayed: true, out_of_scope: false, can_set_state: true, project_code: w.A.code })
    expect(mine.stage_name).toBeTruthy()
    const notMine = (await dl.listDeliverables(w.memberA, { projectId: w.A.id }, '2026-10-01')).find((d) => d.id === id)!
    expect(notMine.delayed).toBe(false)
    await setRaw(id, 'with_client')
    expect((await dl.listDeliverables(w.memberA, { projectId: w.A.id })).find((d) => d.id === id)!.can_set_state).toBe(false)
    expect((await dl.listDeliverables(w.manager, { projectId: w.A.id })).find((d) => d.id === id)!.can_set_state).toBe(true)
  })

  it('allowed_states: what each Level may move it to from where it is, the same answer setDeliverableState gives', async () => {
    const id = await fresh('A', { ownerId: w.memberA.id })
    const other = await fresh('A')
    const states = async (u: typeof w.manager, d: string) => (await dl.listDeliverables(u, { projectId: w.A.id })).find((x) => x.id === d)!.allowed_states
    expect(await states(w.memberA, id)).toEqual(['in_progress', 'internal_review'])
    expect(await states(w.memberA, other)).toEqual([])
    expect(await states(w.manager, id)).toEqual(['in_progress', 'internal_review', 'with_client', 'approved', 'delivered'])
    await setRaw(id, 'with_client')
    expect(await states(w.memberA, id)).toEqual([])
    expect(await states(w.admin, id)).toEqual(DELIVERABLE_STATES.filter((s) => s !== 'with_client'))
    await setRaw(id, 'internal_review')
    expect(await states(w.memberA, id)).toEqual(['not_started', 'in_progress'])
    // The pure rule, for every pair, against the operation.
    for (const from of DELIVERABLE_STATES) {
      await setRaw(id, from)
      const allowed = dl.allowedStates(w.memberA, from, true)
      expect(await states(w.memberA, id)).toEqual(allowed)
      for (const to of DELIVERABLE_STATES.filter((s) => s !== from)) {
        const r = await dl.setDeliverableState(w.memberA, id, to)
        expect(r.ok, `${from} → ${to}`).toBe(allowed.includes(to))
        await setRaw(id, from)
      }
    }
  })

  it('next_task: its open, dated, unarchived task due first, then by title', async () => {
    const id = await fresh('A')
    const t = (title: string, due: string | null, extra: Record<string, string> = {}) =>
      put('tasks', { id: newId(), project_id: w.A.id, workstream_id: w.A.workstream, deliverable_id: id, title, due_on: due, created_by: w.manager.id, created_at: '2026-11-02T04:30:00.000Z', ...extra })
    const next = async () => (await dl.listDeliverables(w.manager, { projectId: w.A.id })).find((d) => d.id === id)!.next_task
    expect(await next()).toBeNull()
    await t('Undated', null)
    await t('Finished', '2026-12-01', { state: 'done' })
    await t('Archived', '2026-12-01', { archived_at: '2026-11-03T04:30:00.000Z' })
    expect(await next()).toBeNull()
    await t('Later', '2026-12-20')
    const b = await t('B draft', '2026-12-10')
    await t('C draft', '2026-12-10')
    expect(await next()).toEqual({ id: b, title: 'B draft', due_on: '2026-12-10' })
    expect((await dl.deliverableDetail(w.manager, id))!.deliverable.next_task?.id).toBe(b)
  })

  it('shows a Member only their Projects, and narrows by state and Workstream', async () => {
    const seen = await dl.listDeliverables(w.memberA)
    expect(seen.length).toBeGreaterThan(0)
    const mine = (await all<{ project_id: string }>('SELECT project_id FROM project_members WHERE user_id = ?', w.memberA.id)).map((m) => m.project_id)
    expect(seen.every((d) => mine.includes(d.project_id))).toBe(true)
    expect(seen.some((d) => d.project_id === w.A.id)).toBe(true)
    expect((await dl.listDeliverables(w.memberB, { projectId: w.A.id }))).toEqual([])
    expect(await dl.listDeliverables(w.outsider)).toEqual([])
    expect(await dl.listDeliverables(w.clientLevel)).toEqual([])
    const done = await fresh('B')
    await setRaw(done, 'approved')
    const approved = await dl.listDeliverables(w.manager, { state: 'approved', workstreamId: w.B.workstream })
    expect(approved.map((d) => d.id)).toEqual([done])
  })

  it('gives the detail: events newest first, links, live tasks; null when hidden', async () => {
    const id = await fresh()
    for (const [i, to] of (['in_progress', 'internal_review'] as const).entries()) {
      await put('deliverable_events', { id: newId(), deliverable_id: id, at: `2026-11-0${i + 1}T04:30:00.000Z`, to_state: to, round: 0 })
    }
    const t = await put('tasks', { id: newId(), project_id: w.A.id, workstream_id: w.A.workstream, deliverable_id: id, title: 'Grade it', created_at: '2026-11-02T04:30:00.000Z' })
    await put('tasks', { id: newId(), project_id: w.A.id, workstream_id: w.A.workstream, deliverable_id: id, title: 'Old', created_at: '2026-11-02T04:30:00.000Z', archived_at: '2026-11-03T00:00:00.000Z' })
    const made = await links.addLink(w.memberA, { projectId: w.A.id, deliverableId: id, label: 'Grade in Resolve', url: 'https://example.com/grade' })
    expect(made.ok).toBe(true)
    const page = (await dl.deliverableDetail(w.memberA, id))!
    expect(page.events.map((e) => e.to_state)).toEqual(['internal_review', 'in_progress'])
    expect(page.tasks).toEqual([{ id: t, title: 'Grade it', state: 'todo' }])
    expect(page.links.map((l) => l.label)).toEqual(['Grade in Resolve'])
    expect(page.deliverable.id).toBe(id)
    expect(await dl.deliverableDetail(w.memberB, id)).toBeNull()
    expect(await dl.deliverableDetail(w.manager, newId())).toBeNull()
  })
})
