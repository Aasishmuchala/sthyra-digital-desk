import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { fromCron } from '@/app/api/health/cron'
import { useTempDb } from './helpers/tempdb'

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
  })

  it('runs the deletes and the Cycle job before the outbox, so a slow mail server cannot keep them from running', async () => {
    const body = await call()
    expect(body.ok).toBe(true)
    const names = Object.keys(body.results)
    expect(names.slice(-2)).toEqual(['outbox', 'outboxLinks'])
    expect(names).toContain('cycles')
  })
})
