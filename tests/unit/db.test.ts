// lib/db.ts: what happens when the database goes quiet (a dead connection on a hosted function). The patience is
// set short here; a query that sleeps on the server stands in for a connection that never answers.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'

process.env.DESK_DB_PATIENCE_MS = '600'
let temp: { done: () => Promise<void> }
let db: typeof import('@/lib/db')

beforeAll(async () => {
  temp = useTempDb('ddesk_udb')
  db = await import('@/lib/db')
  await db.get('SELECT 1 AS one') // the tables are made here, before any clock is read
}, 120_000)

afterAll(async () => {
  await temp.done()
})

describe('a database that does not answer', () => {
  it('a read is asked once more on fresh connections, then fails with a clear error, and the next query works', async () => {
    const t = Date.now()
    await expect(db.get('SELECT pg_sleep(5)')).rejects.toBeInstanceOf(db.Stalled)
    const took = Date.now() - t
    expect(took, 'two waits of 600 ms').toBeGreaterThanOrEqual(1150)
    expect(took).toBeLessThan(4000)
    expect(await db.get<{ one: number }>('SELECT 1 AS one')).toEqual({ one: 1 })
  })

  it('a write is not sent twice', async () => {
    const t = Date.now()
    await expect(db.run("INSERT INTO settings (key, value) SELECT 'slow', pg_sleep(5)::text")).rejects.toThrow('The database did not answer')
    const took = Date.now() - t
    expect(took, 'one wait of 600 ms').toBeGreaterThanOrEqual(550)
    expect(took).toBeLessThan(1150)
    expect(await db.all('SELECT 1 AS one')).toEqual([{ one: 1 }])
  })

  it('a transaction that has opened may take as long as it needs', async () => {
    const out = await db.tx(async () => {
      await db.run('SELECT pg_sleep(1.5)')
      await db.run("INSERT INTO settings (key, value) VALUES ('kept', 'yes') ON CONFLICT (key) DO UPDATE SET value = 'yes'")
      return 'done'
    })
    expect(out).toBe('done')
    expect(await db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'kept'")).toEqual({ value: 'yes' })
  })
})

describe('a NUL character in a text parameter', () => {
  it('becomes U+FFFD before the text is sent, inside a transaction too; it is never just taken out', async () => {
    expect(await db.get('SELECT ?::text AS v', 'a\u0000b')).toEqual({ v: 'a\uFFFDb' })
    expect(await db.tx(() => db.get('SELECT ?::text AS v', 'a\u0000b'))).toEqual({ v: 'a\uFFFDb' })
    // So a text with a NUL in it never equals the text without it.
    expect(await db.get("SELECT (?::text = 'ab') AS same", 'ab\u0000')).toEqual({ same: false })
  })
})

describe('the settings that keep the desk working on Supabase', () => {
  it('one query per connection at a time, and no statements prepared ahead', () => {
    for (const [local, hosted] of [[true, false], [false, false], [false, true]] as const) {
      const s = db.poolSettings(local, hosted)
      // Supabase's pooler never answers queries sent behind another on the same connection.
      expect(s.max_pipeline, `local ${local}, hosted ${hosted}`).toBe(1)
      expect(s.prepare).toBe(false)
      expect(s.max).toBeGreaterThanOrEqual(5)
      expect(s.queue_timeout).toBeGreaterThan(0)
      expect(s.query_timeout).toBeGreaterThan(60)
    }
    // A handful on each hosted function (the pooler allows 200 in all), ten on this Mac.
    expect(db.poolSettings(false, true).max).toBe(6)
    expect(db.poolSettings(true, false).max).toBe(10)
    expect(db.poolSettings(false, false).max).toBe(10)
    expect(db.poolSettings(true, false).ssl).toBe(false)
    expect(db.poolSettings(false, true).ssl).toBe('require')
  })

  it('sixty queries asked at the same moment are each answered with their own result', async () => {
    const out = await Promise.all(Array.from({ length: 60 }, (_, i) => db.get<{ i: number }>('SELECT ?::int AS i', i)))
    expect(out.map((r) => r?.i)).toEqual(Array.from({ length: 60 }, (_, i) => i))
  })
})
