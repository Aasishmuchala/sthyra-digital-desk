import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { fromCron } from '@/app/api/health/cron'
import { put, useTempDb } from './helpers/tempdb'

const tmp = useTempDb('ddesk_ucron')
afterAll(() => tmp.done())

const SECRET = 'abcdefghijklmnopqrstuvwx' // 24 characters
const req = (headers: Record<string, string>) => new Request('http://localhost/api/health/nightly', { headers })

afterEach(() => {
  delete process.env.DESK_CRON_SECRET
  delete process.env.CRON_SECRET
})

describe('fromCron', () => {
  it('accepts x-desk-cron equal to a 24-character DESK_CRON_SECRET', () => {
    process.env.DESK_CRON_SECRET = SECRET
    expect(fromCron(req({ 'x-desk-cron': SECRET }))).toBe(true)
  })
  it('accepts Authorization: Bearer <CRON_SECRET>', () => {
    process.env.CRON_SECRET = SECRET
    expect(fromCron(req({ authorization: `Bearer ${SECRET}` }))).toBe(true)
  })
  it('refuses a wrong value', () => {
    process.env.DESK_CRON_SECRET = SECRET
    process.env.CRON_SECRET = SECRET
    expect(fromCron(req({ 'x-desk-cron': 'wrong-wrong-wrong-wrong-' }))).toBe(false)
    expect(fromCron(req({ authorization: 'Bearer nope' }))).toBe(false)
    expect(fromCron(req({}))).toBe(false)
  })
  it('refuses when the secret is only 8 characters', () => {
    process.env.DESK_CRON_SECRET = SECRET.slice(0, 8)
    expect(fromCron(req({ 'x-desk-cron': SECRET.slice(0, 8) }))).toBe(false)
  })
})

describe('the nightly route', () => {
  let nightly: (r: Request) => Promise<Response>
  const call = async () => {
    process.env.DESK_CRON_SECRET = SECRET
    const res = await nightly(req({ 'x-desk-cron': SECRET }))
    return (await res.json()) as { ok: boolean; results: Record<string, unknown> }
  }

  beforeAll(async () => {
    nightly = (await import('@/app/api/health/nightly/route')).GET
    await (await import('@/lib/db')).get('SELECT 1 AS one') // the tables are made here, not inside a test's time
  }, 120_000)

  it('runs the deletes and the Cycle job before the outbox, so a slow mail server cannot keep them from running', async () => {
    const body = await call()
    expect(body.ok).toBe(true)
    const names = Object.keys(body.results)
    expect(names.slice(-2)).toEqual(['outbox', 'outboxLinks'])
    expect(names).toContain('cycles')
  }, 30_000)

  it('deletes sent emails and read notices older than 180 days and digest runs older than 7; keeps the rest', async () => {
    const { all } = await import('@/lib/db')
    const { addDays, today } = await import('@/lib/format')
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
    await put('users', { id: 'u1', email: 'u1@example.com', name: 'U1', level: 'member', password_hash: 'x', created_at: ago(400) })
    const mail = (id: string, status: string, days: number) =>
      put('outbox', { id, at: ago(days), to_email: 'u1@example.com', subject: 's', text: 't', status, tries: 1, sent_at: status === 'sent' ? ago(days) : null })
    await mail('sent-old', 'sent', 181)
    await mail('sent-new', 'sent', 179)
    await mail('held-old', 'held', 400)
    await mail('failed-old', 'failed', 400)
    const notice = (id: string, days: number, read: boolean) =>
      put('notices', { id, user_id: 'u1', at: ago(days), kind: 'k', title: 't', read_at: read ? ago(days) : null })
    await notice('read-old', 181, true)
    await notice('read-new', 179, true)
    await notice('unread-old', 400, false)
    await put('digest_runs', { day: addDays(today(), -8), user_id: 'u1' })
    await put('digest_runs', { day: addDays(today(), -7), user_id: 'u1' })
    await put('digest_runs', { day: today(), user_id: 'u1' })

    const body = await call()
    expect(body.ok).toBe(true)
    expect((await all<{ id: string }>('SELECT id FROM outbox ORDER BY id')).map((r) => r.id)).toEqual(['failed-old', 'held-old', 'sent-new'])
    expect((await all<{ id: string }>('SELECT id FROM notices ORDER BY id')).map((r) => r.id)).toEqual(['read-new', 'unread-old'])
    expect((await all<{ day: string }>('SELECT day FROM digest_runs ORDER BY day')).map((r) => r.day)).toEqual([addDays(today(), -7), today()])
  }, 30_000)
})
