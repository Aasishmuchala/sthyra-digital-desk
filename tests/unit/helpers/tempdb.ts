// A throwaway database for unit tests: a scratch Postgres database on the private local Postgres of
// scripts/local-pg.mjs (started if need be), emptied here, plus a temporary data folder. lib/db.ts reads DATABASE_URL
// and DESK_DATA_DIR when it is first imported, so call useTempDb() before importing anything that imports lib/db.ts
// (import those modules dynamically afterwards). The app makes the real schema and every migration on the first
// query, and no demo data (DESK_DEMO is switched off). Call done() at the end: it closes the connections.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const PG = process.env.DESK_TEST_PG ?? 'postgres://127.0.0.1:54340'

/** `name` must be a throwaway ddesk_u<letters and digits> database; never the owner's `ddesk` or the browser tests'. */
export function useTempDb(name = 'ddesk_utemp'): { dir: string; done: () => Promise<void> } {
  if (!/^ddesk_u[a-z0-9]+$/.test(name)) throw new Error(`Not a scratch database: ${name}`)
  const reset = spawnSync(process.execPath, [join(ROOT, 'scripts', 'local-pg.mjs'), 'reset', name], { cwd: ROOT, encoding: 'utf8' })
  if (reset.status !== 0) throw new Error(`Could not empty ${name}: ${reset.stderr || reset.stdout}`)
  const dir = mkdtempSync(join(tmpdir(), 'ddesk-unit-'))
  process.env.DATABASE_URL = `${PG}/${name}`
  process.env.DESK_DATA_DIR = dir
  delete process.env.DESK_DEMO
  return {
    dir,
    done: async () => {
      const { closeDb } = await import('@/lib/db')
      await closeDb()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

/** Inserts one row; column names come from the test, values go in as parameters. */
export async function put(table: string, row: Record<string, string | number | null>): Promise<string> {
  const { run } = await import('@/lib/db')
  const keys = Object.keys(row)
  await run(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => row[k]))
  return String(row.id ?? '')
}
