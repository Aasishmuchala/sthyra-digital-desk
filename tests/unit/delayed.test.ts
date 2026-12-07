// lib/delayed.ts and lib/progress.ts: pure, so no database. A date equal to "today" is never Delayed.
import { describe, expect, it } from 'vitest'
import { deliverableDelayed, milestoneDelayed, projectDelayed, workstreamDelayed, workstreamLate, type MilestoneDates, type WorkstreamDates } from '@/lib/delayed'
import { projectProgress, workstreamProgress } from '@/lib/progress'

const ON = '2027-03-10'
const ms = (o: Partial<MilestoneDates> = {}): MilestoneDates => ({ archived_at: null, done_on: null, due_on: null, ...o })
const ws = (o: Partial<WorkstreamDates> = {}): WorkstreamDates => ({ archived_at: null, kind: 'fixed', due_on: null, done_on: null, ...o })

describe('Delayed', () => {
  it('what is late on a Workstream line: the earliest passed day, with what it was', () => {
    const m = (name: string, due_on: string | null, o: Partial<MilestoneDates> = {}) => ({ ...ms({ due_on, ...o }), name })
    const d = (name: string, due_on: string | null, state: 'in_progress' | 'delivered' = 'in_progress') => ({ archived_at: null, due_on, state, name })
    expect(workstreamLate(ws(), [], [], ON)).toBeNull()
    expect(workstreamLate(ws({ due_on: '2027-03-10' }), [m('Launch', '2027-03-10')], [d('Deck', '2027-03-10')], ON)).toBeNull()
    // The Workstream's own date.
    expect(workstreamLate(ws({ due_on: '2027-03-06' }), [], [], ON)).toEqual({ days: 4, was_due_on: '2027-03-06', what: 'workstream', name: null })
    expect(workstreamLate(ws({ due_on: '2027-03-06', done_on: '2027-03-07' }), [], [], ON)).toBeNull()
    expect(workstreamLate(ws({ kind: 'retainer', due_on: '2027-03-06' }), [], [], ON)).toBeNull()
    // A Milestone, the earliest of two; a done or archived one does not count.
    expect(workstreamLate(ws(), [m('Sign-off', '2027-03-08'), m('Launch', '2027-03-03'), m('Kick-off', '2027-03-01', { done_on: '2027-03-01' })], [], ON)).toEqual({
      days: 7, was_due_on: '2027-03-03', what: 'milestone', name: 'Launch',
    })
    // A Deliverable alone makes the line late, though the Workstream itself is not Delayed.
    const w = ws({ due_on: '2027-04-01' })
    expect(workstreamDelayed(w, [], ON)).toBe(false)
    expect(workstreamLate(w, [], [d('Brand guidelines', '2027-03-08'), d('Old deck', '2027-03-01', 'delivered')], ON)).toEqual({
      days: 2, was_due_on: '2027-03-08', what: 'deliverable', name: 'Brand guidelines',
    })
    // Same day: a Milestone before the Workstream's own date before a Deliverable; two Milestones by name.
    expect(workstreamLate(ws({ due_on: '2027-03-05' }), [m('B', '2027-03-05'), m('A', '2027-03-05')], [d('Deck', '2027-03-05')], ON)).toMatchObject({ what: 'milestone', name: 'A', days: 5 })
    expect(workstreamLate(ws({ due_on: '2027-03-05' }), [], [d('Deck', '2027-03-05')], ON)).toMatchObject({ what: 'workstream', name: null })
    // With no Deliverables given it agrees with workstreamDelayed.
    for (const one of [ws(), ws({ due_on: '2027-03-09' }), ws({ kind: 'retainer', due_on: '2027-03-01' }), ws({ due_on: '2027-03-09', archived_at: 'x' })]) {
      for (const list of [[], [m('M', '2027-03-09')], [m('M', '2027-03-11')]]) expect(workstreamLate(one, list, [], ON) !== null).toBe(workstreamDelayed(one, list, ON))
    }
  })

  it('Milestone: the day itself is not late, the day before is, done is never', () => {
    expect(milestoneDelayed(ms({ due_on: '2027-03-10' }), ON)).toBe(false)
    expect(milestoneDelayed(ms({ due_on: '2027-03-09' }), ON)).toBe(true)
    expect(milestoneDelayed(ms({ due_on: '2027-03-09', done_on: '2027-03-09' }), ON)).toBe(false)
    expect(milestoneDelayed(ms({ due_on: '2027-03-09', archived_at: 'x' }), ON)).toBe(false)
    expect(milestoneDelayed(ms(), ON)).toBe(false) // undated
  })

  it('Deliverable: late until delivered', () => {
    const d = (state: 'approved' | 'delivered', due_on: string | null) => ({ archived_at: null, due_on, state })
    expect(deliverableDelayed(d('approved', '2027-03-01'), ON)).toBe(true)
    expect(deliverableDelayed(d('delivered', '2027-03-01'), ON)).toBe(false)
    expect(deliverableDelayed(d('approved', '2027-03-10'), ON)).toBe(false)
    expect(deliverableDelayed(d('approved', null), ON)).toBe(false)
    expect(deliverableDelayed({ ...d('approved', '2027-03-01'), archived_at: 'x' }, ON)).toBe(false)
  })

  it('Workstream: Fixed-scope date, or a Delayed Milestone', () => {
    expect(workstreamDelayed(ws({ due_on: '2027-03-09' }), [], ON)).toBe(true)
    expect(workstreamDelayed(ws({ due_on: '2027-03-09', done_on: '2027-03-08' }), [], ON)).toBe(false)
    expect(workstreamDelayed(ws({ kind: 'retainer', due_on: '2027-03-09' }), [], ON)).toBe(false)
    expect(workstreamDelayed(ws({ kind: 'retainer' }), [ms({ due_on: '2027-03-01' })], ON)).toBe(true)
    expect(workstreamDelayed(ws(), [ms({ due_on: '2027-03-10' })], ON)).toBe(false)
    expect(workstreamDelayed(ws({ due_on: '2027-03-01', archived_at: 'x' }), [], ON)).toBe(false)
  })

  it('Project: only Active or Paused; own date or a Delayed Workstream', () => {
    const late = [{ workstream: ws(), milestones: [ms({ due_on: '2027-03-01' })] }]
    expect(projectDelayed({ status: 'completed', due_on: '2027-01-01' }, [], ON)).toBe(false)
    expect(projectDelayed({ status: 'cancelled', due_on: '2027-01-01' }, late, ON)).toBe(false)
    expect(projectDelayed({ status: 'active', due_on: '2027-01-01' }, [], ON)).toBe(true)
    expect(projectDelayed({ status: 'paused', due_on: '2027-03-10' }, [], ON)).toBe(false)
    expect(projectDelayed({ status: 'active', due_on: '2027-12-01' }, late, ON)).toBe(true)
    expect(projectDelayed({ status: 'active', due_on: null }, [{ workstream: ws(), milestones: [] }], ON)).toBe(false)
  })
})

describe('progress', () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ id: `s${i + 1}`, sort: i, skipped: 0 }))
  const at = (n: number, done_on: string | null = null) => ({ kind: 'fixed' as const, done_on, stage_id: `s${n}` })

  it('Workstream: share of Stages passed, 100 when done, null for a Retainer', () => {
    expect(workstreamProgress(at(1), six)).toBe(0)
    expect(workstreamProgress(at(3), six)).toBe(33)
    expect(workstreamProgress(at(6), six)).toBe(83)
    expect(workstreamProgress(at(3, '2027-03-01'), six)).toBe(100)
    expect(workstreamProgress({ kind: 'retainer', done_on: null, stage_id: 's1' }, six)).toBeNull()
  })

  it('skipped Stages do not count, and an unknown or missing Stage is 0', () => {
    const skipped = six.map((s, i) => (i === 1 || i === 3 ? { ...s, skipped: 1 } : s)) // live: s1 s3 s5 s6
    expect(workstreamProgress(at(5), skipped)).toBe(50)
    expect(workstreamProgress(at(2), skipped)).toBe(0)
    expect(workstreamProgress({ kind: 'fixed', done_on: null, stage_id: null }, six)).toBe(0)
    expect(workstreamProgress(at(1), [])).toBe(0)
  })

  it('Project: the rounded mean of the numbers that exist', () => {
    expect(projectProgress([33, 83, null])).toBe(58)
    expect(projectProgress([null])).toBeNull()
    expect(projectProgress([])).toBeNull()
    expect(projectProgress([100, 0])).toBe(50)
  })
})
