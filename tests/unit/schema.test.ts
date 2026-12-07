// lib/schema.ts: the whole data model as made on a new database. The tables, their indexes, the CHECKs built from
// lib/domain.ts, and that nothing a business table points at is deleted along with it. The Template list is replaced
// here by one small Template, so the one-time Template seed is exercised too.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import postgres from 'postgres'
import { put, useTempDb } from './helpers/tempdb'

vi.mock('@/lib/templates-seed', () => ({
  TEMPLATES: [
    {
      category: 'website',
      defaultKind: 'fixed',
      stages: [{ name: 'Discovery', whatHappens: 'Workshops', finishedWhen: 'Sitemap agreed' }, { name: 'Design' }],
      tasks: [
        { stage: 'Discovery', title: 'Kick-off workshop', department: 'creative', due: '2 working days' },
        { stage: null, title: 'Set up the project folder' },
      ],
      deliverables: [{ name: 'Home page design', madeIn: 'Design', roundsAgreed: 3, notes: 'Desktop and phone' }],
      milestones: [{ name: 'Sitemap signed off', closes: 'Discovery', when: 'End of week 2' }],
    },
  ],
}))

let temp: { done: () => Promise<void> }
let db: typeof import('@/lib/db')

const TABLES = [
  'activity', 'clients', 'client_notes', 'contacts', 'counters', 'cycles', 'deliverable_comments', 'deliverable_events',
  'deliverables', 'digest_runs', 'enquiries', 'enquiry_categories', 'files', 'limit_hits', 'links', 'migrations',
  'milestones', 'notices', 'outbox', 'project_contacts', 'project_members', 'projects', 'reset_asks', 'reset_tokens',
  'sessions', 'settings', 'sign_in_tries', 'task_blocks', 'task_checklist', 'task_comments', 'tasks', 'template_deliverables',
  'template_milestones', 'template_stages', 'template_tasks', 'templates', 'user_departments', 'users', 'workstream_stages',
  'workstreams',
]
const CASCADE_ALLOWED = ['digest_runs', 'notices', 'reset_tokens', 'sessions']
const AT = '2026-12-07T10:00:00.000Z'

/** The Postgres error code a write fails with, or 'ok'. */
async function code(write: () => Promise<unknown>): Promise<string> {
  try {
    await write()
    return 'ok'
  } catch (e) {
    return String((e as { code?: string }).code)
  }
}

beforeAll(async () => {
  temp = useTempDb('ddesk_uschema')
  db = await import('@/lib/db')
  await db.get('SELECT 1 AS one') // the tables are made here
  await put('users', { id: 'u1', email: 'asha@example.com', name: 'Asha', level: 'manager', password_hash: 'x', created_at: AT })
  await put('clients', { id: 'c1', name: 'Kaveri Estates', created_at: AT })
  await put('enquiries', { id: 'e1', client_id: 'c1', title: 'New website', received_on: '2026-12-01', created_at: AT })
  await put('projects', { id: 'p1', client_id: 'c1', enquiry_id: 'e1', code: 'SD-26-001', name: 'Kaveri website', created_at: AT })
  await put('workstreams', { id: 'w1', project_id: 'p1', category: 'website', kind: 'fixed', created_at: AT })
}, 120_000)

afterAll(async () => {
  await temp.done()
})

describe('the tables', () => {
  it('are exactly the forty of the data model, migrations included', async () => {
    const rows = await db.all<{ name: string }>(
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1",
    )
    expect(rows.map((r) => r.name)).toEqual([...TABLES].sort())
    expect(rows).toHaveLength(40)
  })

  it('record the base schema as 000-base', async () => {
    expect(await db.all<{ name: string }>('SELECT name FROM migrations')).toEqual([{ name: '000-base' }])
  })

  it('give every foreign-key column an index that starts with it', async () => {
    const missing = await db.all<{ tbl: string; col: string }>(`
      SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
         AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1])
       ORDER BY 1, 2`)
    expect(missing).toEqual([])
  })

  it('never delete a business row along with the row it points at', async () => {
    const cascading = await db.all<{ tbl: string }>(`
      SELECT DISTINCT conrelid::regclass::text AS tbl FROM pg_constraint
       WHERE contype = 'f' AND confdeltype = 'c' AND connamespace = 'public'::regnamespace ORDER BY 1`)
    for (const r of cascading) expect(CASCADE_ALLOWED, r.tbl).toContain(r.tbl)
    const other = await db.all(`SELECT conname FROM pg_constraint
       WHERE contype = 'f' AND confdeltype NOT IN ('a', 'c') AND connamespace = 'public'::regnamespace`)
    expect(other, 'no SET NULL or other delete action either').toEqual([])
  })
})

describe('the CHECKs built from lib/domain.ts', () => {
  it('refuse a Level, a Category, a task state and a month that do not exist', async () => {
    expect(await code(() => put('users', { id: 'u2', email: 'old@example.com', name: 'Old', level: 'employee', password_hash: 'x', created_at: AT }))).toBe('23514')
    expect(await code(() => put('enquiry_categories', { enquiry_id: 'e1', category: 'seo' }))).toBe('23514')
    expect(await code(() => put('tasks', { id: 't1', project_id: 'p1', workstream_id: 'w1', title: 'Wireframes', state: 'review', created_at: AT }))).toBe('23514')
    expect(await code(() => put('cycles', { id: 'cy1', workstream_id: 'w1', month: '2027-13', starts_on: '2027-01-01', ends_on: '2027-01-31', made_by: 'job', created_at: AT }))).toBe('23514')
  })

  it('accept the same rows with values from the lists', async () => {
    expect(await code(() => put('enquiry_categories', { enquiry_id: 'e1', category: 'social_media' }))).toBe('ok')
    expect(await code(() => put('tasks', { id: 't1', project_id: 'p1', workstream_id: 'w1', title: 'Wireframes', state: 'in_review', created_at: AT }))).toBe('ok')
    expect(await code(() => put('cycles', { id: 'cy1', workstream_id: 'w1', month: '2027-12', starts_on: '2027-12-01', ends_on: '2027-12-31', made_by: 'job', created_at: AT }))).toBe('ok')
  })
})

describe('Workstreams', () => {
  it('allow one per Category in a Project', async () => {
    expect(await code(() => put('workstreams', { id: 'w2', project_id: 'p1', category: 'website', kind: 'fixed', created_at: AT }))).toBe('23505')
  })

  it('are Blocked only with a reason', async () => {
    expect(await code(() => put('workstreams', { id: 'w3', project_id: 'p1', category: 'branding', kind: 'fixed', blocked_at: AT, created_at: AT }))).toBe('23514')
    expect(await code(() => db.run("UPDATE workstreams SET blocked_reason = 'Waiting for the logo files' WHERE id = 'w1'"))).toBe('23514')
  })

  it('are a Retainer exactly when they carry a retainer status', async () => {
    expect(await code(() => put('workstreams', { id: 'w4', project_id: 'p1', category: 'social_media', kind: 'retainer', created_at: AT }))).toBe('23514')
    expect(await code(() => put('workstreams', { id: 'w5', project_id: 'p1', category: 'campaigns', kind: 'fixed', retainer_status: 'running', created_at: AT }))).toBe('23514')
    expect(await code(() => put('workstreams', { id: 'w6', project_id: 'p1', category: 'social_media', kind: 'retainer', retainer_status: 'running', created_at: AT }))).toBe('ok')
  })
})

describe('defaults', () => {
  it('give a new person the lavender theme, the morning email and no Department', async () => {
    expect(await db.get('SELECT theme, digest FROM users WHERE id = ?', 'u1')).toEqual({ theme: 'lavender', digest: 1 })
  })
})

describe('the starting Templates', () => {
  const seeded = () =>
    db.all<{ what: string; name: string; stage: string | null }>(`
      SELECT 'stage' AS what, name, NULL AS stage FROM template_stages
      UNION ALL SELECT 'task', t.title, s.name FROM template_tasks t LEFT JOIN template_stages s ON s.id = t.stage_id
      UNION ALL SELECT 'deliverable', d.name, s.name FROM template_deliverables d LEFT JOIN template_stages s ON s.id = d.stage_id
      UNION ALL SELECT 'milestone', m.name, s.name FROM template_milestones m LEFT JOIN template_stages s ON s.id = m.stage_id
      ORDER BY 1, 2`)

  it('are written once into empty tables, with Stages named in the seed turned into ids', async () => {
    expect(await db.all('SELECT category, default_kind FROM templates')).toEqual([{ category: 'website', default_kind: 'fixed' }])
    expect(await seeded()).toEqual([
      { what: 'deliverable', name: 'Home page design', stage: 'Design' },
      { what: 'milestone', name: 'Sitemap signed off', stage: 'Discovery' },
      { what: 'stage', name: 'Design', stage: null },
      { what: 'stage', name: 'Discovery', stage: null },
      { what: 'task', name: 'Kick-off workshop', stage: 'Discovery' },
      { what: 'task', name: 'Set up the project folder', stage: null },
    ])
    expect(await db.get("SELECT due_rule, department, first_cycle_only, sort FROM template_tasks WHERE title = 'Kick-off workshop'")).toEqual({
      due_rule: '2 working days',
      department: 'creative',
      first_cycle_only: 0,
      sort: 0,
    })
    expect(await db.get('SELECT rounds_agreed, description FROM template_deliverables')).toEqual({ rounds_agreed: 3, description: 'Desktop and phone' })
  })

  it('are not written again while any Template is left, and are written again into emptied tables', async () => {
    await db.closeDb()
    await db.get('SELECT 1 AS one')
    expect((await seeded()).length).toBe(6)
    for (const t of ['template_milestones', 'template_deliverables', 'template_tasks', 'template_stages', 'templates']) await db.run(`DELETE FROM ${t}`)
    await db.closeDb()
    await db.get('SELECT 1 AS one')
    expect((await seeded()).length).toBe(6)
  })
})

/** Sets the variables for the length of `work`, then puts back what was there. */
async function withEnv<T>(vars: Record<string, string | undefined>, work: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  const set = (v: Record<string, string | undefined>) => {
    for (const [k, x] of Object.entries(v)) {
      if (x === undefined) delete process.env[k]
      else process.env[k] = x
    }
  }
  set(vars)
  try {
    return await work()
  } finally {
    set(saved)
  }
}

/** A new, empty scratch database of this file's own (`ddesk_uschema<suffix>`), and a connection to it whose tables
 * land in `schema` (made here unless it is `public`). Answers the connection; end it after use. */
function freshDb(suffix: string, schema: string): postgres.Sql {
  const name = `ddesk_uschema${suffix}`
  const root = resolve(__dirname, '..', '..')
  const reset = spawnSync(process.execPath, [join(root, 'scripts', 'local-pg.mjs'), 'reset', name], { cwd: root, encoding: 'utf8' })
  if (reset.status !== 0) throw new Error(`Could not empty ${name}: ${reset.stderr || reset.stdout}`)
  const url = (process.env.DATABASE_URL as string).replace(/\/[^/]+$/, `/${name}`)
  return postgres(url, { max: 1, onnotice: () => {}, connection: schema === 'public' ? {} : { search_path: schema } })
}

/** prepare() on a new database whose tables land in the schema `desk`; answers how many people it made. */
async function prepareIn(suffix: string, vars: Record<string, string | undefined>): Promise<number> {
  const sql = freshDb(suffix, 'desk')
  try {
    await sql.unsafe('CREATE SCHEMA desk')
    await withEnv(vars, async () => (await import('@/lib/schema')).prepare(sql))
    const [{ n }] = await sql.unsafe<{ n: number }[]>('SELECT count(*)::int AS n FROM desk.users')
    return n
  } finally {
    await sql.end()
  }
}

describe('the local-only switches do nothing on Vercel', () => {
  it('DESK_DEMO=1 seeds the demo people on this Mac, and leaves a hosted desk empty', async () => {
    expect(await prepareIn('demolocal', { DESK_DEMO: '1', VERCEL: undefined })).toBeGreaterThan(0)
    expect(await prepareIn('demohosted', { DESK_DEMO: '1', VERCEL: '1' })).toBe(0)
  }, 120_000)
})

describe('a hosted desk never makes its tables in the public schema', () => {
  it('prepare() on Vercel refuses when the login lands in public, says what to do, and makes nothing', async () => {
    const sql = freshDb('pub', 'public')
    try {
      const made = withEnv({ VERCEL: '1', DESK_DEMO: undefined }, async () => (await import('@/lib/schema')).prepare(sql))
      await expect(made).rejects.toThrow(/ddesk_app.*DEPLOY\.md/s)
      const [{ users }] = await sql.unsafe<{ users: string | null }[]>("SELECT to_regclass('users')::text AS users")
      expect(users).toBeNull()
    } finally {
      await sql.end()
    }
  }, 60_000)

  it('makes them in its own schema on Vercel, and in public off Vercel', async () => {
    expect(await prepareIn('own', { VERCEL: '1', DESK_DEMO: undefined })).toBe(0)
    const sql = freshDb('local', 'public')
    try {
      await withEnv({ VERCEL: undefined, DESK_DEMO: undefined }, async () => (await import('@/lib/schema')).prepare(sql))
      const [{ users }] = await sql.unsafe<{ users: string | null }[]>("SELECT to_regclass('public.users')::text AS users")
      expect(users).toBe('users')
    } finally {
      await sql.end()
    }
  }, 60_000)
})
