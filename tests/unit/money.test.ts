// lib/money.ts: money is answered only to Admin and Manager, a Member's write is refused and changes nothing, a change
// is recorded (kind 'value'), and sums keep one-time and "a month" apart. Company-wide figures are Admin only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Activity } from '@/lib/types'
import { useTempDb } from './helpers/tempdb'
import type { World } from './helpers/world'

let temp: { done: () => Promise<void> }
let db: typeof import('@/lib/db')
let money: typeof import('@/lib/money')
let w: World

beforeAll(async () => {
  temp = useTempDb('ddesk_umoney')
  db = await import('@/lib/db')
  money = await import('@/lib/money')
  const { makeWorld } = await import('./helpers/world')
  w = await makeWorld()
}, 120_000)

afterAll(async () => {
  await temp.done()
})

const agreedOf = async (id: string) =>
  (await db.get<{ v: number | null; m: number }>('SELECT agreed_value AS v, agreed_monthly AS m FROM projects WHERE id = ?', id))!

describe('reading', () => {
  it('answers a Member nothing', async () => {
    expect(money.canSeeMoney(w.memberA)).toBe(false)
    expect((await money.agreedValues(w.memberA, [w.A.id])).size).toBe(0)
    expect((await money.expectedValues(w.memberA, [w.enquiries.open])).size).toBe(0)
    expect((await money.agreedValues(w.clientLevel, [w.A.id])).size).toBe(0)
    expect((await money.agreedValues(w.inactive, [w.A.id])).size).toBe(0)
  })

  it('answers a Manager each Project’s Agreed value', async () => {
    expect(money.canSeeMoney(w.manager)).toBe(true)
    const v = await money.agreedValues(w.manager, [w.A.id, w.B.id])
    expect(v.size).toBe(2)
    expect(v.get(w.A.id)).toEqual({ amount: 4750000, monthly: false })
    expect(v.get(w.B.id)).toEqual({ amount: 1830000, monthly: false })
    expect((await money.expectedValues(w.manager, [w.enquiries.open])).get(w.enquiries.open)).toEqual({ amount: 3640000, monthly: false })
    expect((await money.agreedValues(w.manager, [])).size).toBe(0)
  })

  it('totals each Client for a Manager, and nothing for a Member', async () => {
    const t = await money.clientTotals(w.manager, [w.client])
    expect(t.get(w.client)).toEqual({ agreed: { oneTime: 6580000, monthly: 0 }, openExpected: { oneTime: 3640000, monthly: 0 } })
    expect((await money.clientTotals(w.memberA, [w.client])).size).toBe(0)
  })
})

describe('writing', () => {
  it('refuses a Member and leaves the row as it was', async () => {
    const r = await money.setAgreedValue(w.memberA, w.A.id, 1)
    expect(r).toEqual({ ok: false, error: 'You cannot do that.' })
    expect(await agreedOf(w.A.id)).toEqual({ v: 4750000, m: 0 })
    expect(await money.setExpectedValue(w.memberA, w.enquiries.open, 1)).toEqual({ ok: false, error: 'You cannot do that.' })
  })

  it('refuses an amount that is not whole rupees', async () => {
    for (const bad of [-1, 12.5, 1_000_000_000_001, Number.NaN]) {
      expect(await money.setAgreedValue(w.manager, w.A.id, bad)).toEqual({ ok: false, error: 'Write the amount in whole rupees.' })
    }
    expect(await agreedOf(w.A.id)).toEqual({ v: 4750000, m: 0 })
    expect(await money.setAgreedValue(w.manager, 'no-such-project', 5)).toEqual({ ok: false, error: 'That was not found.' })
  })

  it('sets the Agreed value and records one change', async () => {
    expect(await money.setAgreedValue(w.manager, w.A.id, 5000000)).toEqual({ ok: true, data: null })
    expect(await agreedOf(w.A.id)).toEqual({ v: 5000000, m: 0 })
    const rows = await db.all<Activity>('SELECT * FROM activity WHERE subject_id = ?', w.A.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'value', subject_type: 'project', old_value: '4750000', new_value: '5000000', project_id: w.A.id })
  })

  it('keeps the pipeline for Admin only, with one-time and a month apart', async () => {
    expect(await money.pipelineTotals(w.admin)).toEqual({ oneTime: 3640000, monthly: 0 })
    expect(await money.pipelineTotals(w.manager)).toBeNull()
    expect(await money.pipelineTotals(w.memberA)).toBeNull()
    expect(await money.setExpectedValue(w.manager, w.enquiries.open, 120000, true)).toEqual({ ok: true, data: null })
    expect(await money.pipelineTotals(w.admin)).toEqual({ oneTime: 0, monthly: 120000 })
    const [row] = await db.all<Activity>('SELECT * FROM activity WHERE subject_id = ?', w.enquiries.open)
    expect(row).toMatchObject({ kind: 'value', old_value: '3640000', new_value: '120000 a month', client_id: w.client })
  })

  it('carries the Expected value to a Project on Won, with its marker, unless an amount is given', async () => {
    await db.run('UPDATE projects SET agreed_value = NULL WHERE id = ?', w.B.id)
    expect(await db.tx(() => money.carryValue(w.manager, w.enquiries.open, w.B.id))).toEqual({ ok: true, data: { amount: 120000, monthly: true } })
    expect(await agreedOf(w.B.id)).toEqual({ v: 120000, m: 1 })
    expect(await money.carryValue(w.manager, w.enquiries.wonB, w.B.id, 1830000, false)).toEqual({ ok: true, data: { amount: 1830000, monthly: false } })
    expect(await agreedOf(w.B.id)).toEqual({ v: 1830000, m: 0 })
    expect(await money.carryValue(w.memberB, w.enquiries.wonB, w.B.id, 1)).toEqual({ ok: false, error: 'You cannot do that.' })
  })
})
