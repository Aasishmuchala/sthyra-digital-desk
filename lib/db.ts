// The one database: Postgres (Supabase when hosted, a private local Postgres on this Mac otherwise).
// Use all() / get() / run() / tx() below; never connect anywhere else. EVERY one of them is async: await it.
//
// SQL is written with `?` placeholders, as before; they are turned into Postgres's $1, $2 ... here.
// Whole numbers and decimals come back as JavaScript numbers (count(*), sum(...) included).
import postgres from 'postgres'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { waitUntil } from '@vercel/functions'
import { prepare } from './schema'

/** Where the database is. Hosted: Supabase's connection string (the pooler, port 6543). Local: scripts/local-pg.mjs. */
export const DATABASE_URL = process.env.DATABASE_URL || 'postgres://127.0.0.1:54340/ddesk'

/** Local-disk file storage (DESK_STORAGE=local only; a hosted installation keeps files in the bucket). */
export const DATA_DIR = process.env.DESK_DATA_DIR ? process.env.DESK_DATA_DIR : join(process.cwd(), '.data')
export const FILES_DIR = join(DATA_DIR, 'files')

type Sql = postgres.Sql
type Param = string | number | boolean | null | Uint8Array
type Holder = typeof globalThis & { __deskSql?: Sql; __deskReady?: Promise<void> }

/** True on Vercel, where a function is paused the moment its response is sent. */
const HOSTED = !!process.env.VERCEL
/** How long an unused connection is kept, in seconds. Short on Vercel: see keepAwakeUntilIdle(). */
const IDLE_SECONDS = HOSTED ? 5 : 20
/** How long a query outside a transaction may wait for its answer (DESK_DB_PATIENCE_MS, default 12 s). */
const PATIENCE_MS = Math.max(200, Number(process.env.DESK_DB_PATIENCE_MS) || 12_000)

/** The database did not answer in time. Nothing is known of the query; the next one runs as usual. */
export class Stalled extends Error {
  constructor() {
    super('The database did not answer. Please try again.')
    this.name = 'Stalled'
  }
}

const asNumber = (oid: number) => ({ to: oid, from: [oid], serialize: (v: unknown) => String(v), parse: (v: string) => Number(v) })

/**
 * How the desk talks to Postgres. Exported for the tests: two of these settings are what keeps it working on
 * Supabase, and a change to either must be a deliberate one.
 */
export function poolSettings(local: boolean, hosted: boolean) {
  return {
    // Supabase's pooler hands each transaction a different connection, so statements cannot be prepared ahead.
    prepare: false,
    // ONE query on a connection at a time. The driver would otherwise send up to 100 down one connection before the
    // answers come back when all are busy; Supabase's pooler answers the first of those and never the rest, so pages
    // opened at the same moment hung (found on the live desk, 30 Nov 2026).
    max_pipeline: 1,
    // With one query per connection, the connections are what serve people at the same moment. A Vercel function
    // is one of several, so each keeps a handful; the pooler allows 200 in all.
    max: hosted ? 6 : 10,
    idle_timeout: IDLE_SECONDS,
    connect_timeout: 15,
    // A query that cannot get a connection for this long fails by itself, without having been sent.
    queue_timeout: 20,
    // The last resort for a connection that has gone silent, transactions included (seconds). Well above the
    // slowest real work: making the tables on a new installation.
    query_timeout: 180,
    ssl: local ? (false as const) : ('require' as const),
  }
}

function connect(): Sql {
  const local = /@?(127\.0\.0\.1|localhost)[:/]/.test(DATABASE_URL)
  return postgres(DATABASE_URL, {
    ...poolSettings(local, HOSTED),
    onnotice: () => {},
    types: { int8: asNumber(20), numeric: asNumber(1700) },
  })
}

function base(): Sql {
  const g = globalThis as Holder
  if (!g.__deskSql) g.__deskSql = connect()
  return g.__deskSql
}

/** Tables, later changes and (with DESK_DEMO=1) the demo studio, made once per server process before the first query. */
function ready(): Promise<void> {
  const g = globalThis as Holder
  if (!g.__deskReady) {
    // Local file storage keeps uploads in a folder on this machine: make sure it is there. A hosted
    // installation keeps files in the bucket and has no disk to write to, so a failure here is not an error.
    if ((process.env.DESK_STORAGE ?? 'local') === 'local' && !process.env.VERCEL) {
      try {
        mkdirSync(FILES_DIR, { recursive: true })
      } catch {
        // Nothing to do: local uploads will say so themselves if the folder cannot be made.
      }
    }
    g.__deskReady = prepare(base()).catch((e) => {
      g.__deskReady = undefined
      throw e
    })
  }
  return g.__deskReady
}

// Inside tx(), every query must go through that transaction's own connection. This carries it to all()/get()/run().
const inTx = new AsyncLocalStorage<Sql>()

const converted = new Map<string, string>()
/** `?` → $1, $2 ... (not inside 'quoted text'). */
export function toPg(sql: string): string {
  const hit = converted.get(sql)
  if (hit !== undefined) return hit
  let out = ''
  let n = 0
  let quoted = false
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i]
    if (c === "'") quoted = !quoted
    out += c === '?' && !quoted ? `$${++n}` : c
  }
  if (converted.size < 5000) converted.set(sql, out)
  return out
}

// Vercel pauses a function as soon as its response is sent, timers and all. A connection left open across such a
// pause can be dead on waking (the pooler or the network dropped it meanwhile), and a query sent down it waits for an
// answer that never comes. So after every query the function is kept awake until the connections have sat unused
// long enough for postgres.js to close them itself (idle_timeout). A paused function then holds no connection.
let lastUsed = 0
let awake = false
function keepAwakeUntilIdle(): void {
  if (!HOSTED) return
  lastUsed = Date.now()
  if (awake) return
  awake = true
  const quiet = (IDLE_SECONDS + 1.5) * 1000
  waitUntil(
    (async () => {
      try {
        for (;;) {
          const left = quiet - (Date.now() - lastUsed)
          if (left <= 0) break
          await new Promise((r) => setTimeout(r, left + 25))
        }
      } finally {
        awake = false
      }
    })(),
  )
}

/** A plain read can be asked again safely; anything that writes or locks cannot. */
const isRead = (sql: string) => /^\s*select\b/i.test(sql) && !/\b(pg_advisory|nextval|for\s+update|into)\b/i.test(sql)

async function query(sql: string, given: Param[]): Promise<postgres.RowList<postgres.Row[]>> {
  // Postgres refuses a NUL character in text. Each one becomes U+FFFD (the mark for a character that could not be kept)
  // before the text is sent. It is not simply taken out: an id with a NUL in it would then turn into a real id that the
  // code above the database never saw, and a check made on the argument itself could be walked around.
  const params = given.map((p) => (typeof p === 'string' && p.includes('\u0000') ? p.replaceAll('\u0000', '\uFFFD') : p))
  const t = inTx.getStore()
  if (t) return t.unsafe(toPg(sql), params as never[])
  await ready()
  // Outside a transaction a query gets PATIENCE_MS. The driver then cancels that one query (and, if even the cancel
  // goes unanswered, closes that one connection); everything else carries on.
  const ask = async () => {
    const limit = AbortSignal.timeout(PATIENCE_MS)
    try {
      return await base().unsafe(toPg(sql), params as never[]).signal(limit)
    } catch (e) {
      if (limit.aborted) throw new Stalled()
      throw e
    }
  }
  try {
    return await ask()
  } catch (e) {
    // One more try, for reads only (a write may have reached the database before it went quiet).
    if (e instanceof Stalled && isRead(sql)) return await ask()
    throw e
  } finally {
    keepAwakeUntilIdle()
  }
}

/** Every row. */
export async function all<T = Record<string, unknown>>(sql: string, ...params: Param[]): Promise<T[]> {
  return (await query(sql, params)).map((r) => ({ ...r })) as T[]
}
/** The first row, or undefined. */
export async function get<T = Record<string, unknown>>(sql: string, ...params: Param[]): Promise<T | undefined> {
  const rows = await query(sql, params)
  return rows.length > 0 ? ({ ...rows[0] } as T) : undefined
}
/** An insert, update or delete. `changes` is how many rows it touched. */
export async function run(sql: string, ...params: Param[]): Promise<{ changes: number }> {
  return { changes: (await query(sql, params)).count ?? 0 }
}
/** Several writes that succeed or fail together. Inside, use all()/get()/run() as usual (awaited). */
export async function tx<T>(work: () => Promise<T>): Promise<T> {
  if (inTx.getStore()) return work()
  await ready()
  try {
    return (await base().begin((t) => inTx.run(t as unknown as Sql, work))) as T
  } finally {
    keepAwakeUntilIdle()
  }
}
/** A new row id. */
export function newId(): string {
  return randomBytes(9).toString('base64url')
}
/** Now, as ISO text. */
export function now(): string {
  return new Date().toISOString()
}
/** Closes the connections (tests and scripts; a server never needs it). */
export async function closeDb(): Promise<void> {
  const g = globalThis as Holder
  if (g.__deskSql) await g.__deskSql.end({ timeout: 5 })
  g.__deskSql = undefined
  g.__deskReady = undefined
}
