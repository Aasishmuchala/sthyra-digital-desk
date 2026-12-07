// Fences read the source, not the database. They fail when:
//   (a) a money column is named outside lib/schema.ts, lib/money.ts and lib/seed.ts;
//   (b) a DELETE FROM names a table outside the short list of tables whose rows may go;
//   (c) a page under app/ starts without requireUser( or requireProject( (sign-in, setup, reset and / excepted);
//   (d) a 'use server' file under app/ has more exported actions than actionUser( calls (the doors excepted).
// Each check is a plain function, first shown to catch a planted mistake, then run over the real files.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '..', '..')

type Source = { path: string; text: string }

/** Every .ts/.tsx/.js/.mjs file under the given folders (relative to the repo, with forward slashes). */
function sources(...dirs: string[]): Source[] {
  const out: Source[] = []
  const walk = (abs: string) => {
    for (const name of readdirSync(abs)) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      const p = join(abs, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push({ path: relative(ROOT, p).split(sep).join('/'), text: readFileSync(p, 'utf8') })
    }
  }
  for (const d of dirs) if (existsSync(join(ROOT, d))) walk(join(ROOT, d))
  return out
}

const MONEY = /\b(expected_value|expected_monthly|agreed_value|agreed_monthly)\b/
const MONEY_FILES = new Set(['lib/schema.ts', 'lib/money.ts', 'lib/seed.ts'])

/** (a) Files that name a money column but may not. */
function moneyLeaks(files: Source[]): string[] {
  return files.filter((f) => !MONEY_FILES.has(f.path) && MONEY.test(f.text)).map((f) => f.path)
}

const DELETABLE = new Set([
  'sessions', 'sign_in_tries', 'limit_hits', 'reset_tokens', 'reset_asks', 'activity', 'notices', 'outbox',
  'user_departments', 'enquiry_categories', 'project_members', 'project_contacts', 'task_blocks', 'task_checklist',
  'digest_runs',
])

/** (b) `path: table` for each DELETE FROM a table whose rows must never go. A table name that is not a plain word
 * (built at run time) counts as outside the list. */
function forbiddenDeletes(files: Source[]): string[] {
  const out: string[] = []
  for (const f of files) {
    for (const m of f.text.matchAll(/\bDELETE\s+FROM\s+([^\s;`'"()]+)/gi)) {
      const table = m[1].toLowerCase()
      if (!DELETABLE.has(table)) out.push(`${f.path}: ${m[1]}`)
    }
  }
  return out
}

const OPEN_PAGES = /^app\/(page\.tsx$|sign-in\/|setup\/|reset\/)/

/** (c) Pages that do not start with requireUser( or requireProject(. */
function unguardedPages(files: Source[]): string[] {
  return files
    .filter((f) => /^app\/(.+\/)?page\.tsx$/.test(f.path) && !OPEN_PAGES.test(f.path))
    .filter((f) => !f.text.includes('requireUser(') && !f.text.includes('requireProject('))
    .map((f) => f.path)
}

const OPEN_ACTIONS = /^app\/(actions\.ts$|sign-in\/|setup\/|reset\/|account\/)/

/** Does the file begin with the 'use server' directive (after any comments)? */
const isServerFile = (text: string) =>
  /^\s*['"]use server['"]/.test(text.replace(/^(\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/))*/, ''))

/** (d) 'use server' files with more `export async function` than `actionUser(` calls. */
function unguardedActions(files: Source[]): string[] {
  const out: string[] = []
  for (const f of files) {
    if (!f.path.startsWith('app/') || OPEN_ACTIONS.test(f.path) || !isServerFile(f.text)) continue
    const actions = f.text.match(/export\s+async\s+function\b/g)?.length ?? 0
    const guards = f.text.match(/actionUser\(/g)?.length ?? 0
    if (actions > guards) out.push(`${f.path}: ${actions} actions, ${guards} actionUser( calls`)
  }
  return out
}

describe('the fences catch what they are for', () => {
  it('(a) a money column outside lib/money.ts', () => {
    const files = [
      { path: 'app/projects/page.tsx', text: 'SELECT agreed_value FROM projects' },
      { path: 'lib/money.ts', text: 'SELECT agreed_value FROM projects' },
      { path: 'lib/projects.ts', text: 'SELECT name FROM projects' },
    ]
    expect(moneyLeaks(files)).toEqual(['app/projects/page.tsx'])
  })

  it('(b) a DELETE FROM a business table', () => {
    const files = [
      { path: 'lib/tasks.ts', text: "await run('DELETE FROM tasks WHERE id = ?', id)\nawait run('delete from task_blocks WHERE task_id = ?', id)" },
      { path: 'lib/x.ts', text: 'await run(`DELETE FROM ${table} WHERE id = ?`, id)' },
    ]
    expect(forbiddenDeletes(files)).toEqual(['lib/tasks.ts: tasks', 'lib/x.ts: ${table}'])
  })

  it('(c) a page that does not ask who is looking', () => {
    const files = [
      { path: 'app/tasks/page.tsx', text: 'export default async function Page() { return null }' },
      { path: 'app/projects/[code]/page.tsx', text: 'const project = await requireProject(code, user)' },
      { path: 'app/sign-in/page.tsx', text: 'export default function SignIn() {}' },
      { path: 'app/page.tsx', text: 'export default function Home() {}' },
    ]
    expect(unguardedPages(files)).toEqual(['app/tasks/page.tsx'])
  })

  it('(d) a server action file with an unguarded action', () => {
    const files = [
      { path: 'app/tasks/actions.ts', text: "// Task actions.\n'use server'\nexport async function a() { await actionUser() }\nexport async function b() {}" },
      { path: 'app/clients/actions.ts', text: "'use server'\nexport async function a() { await actionUser() }" },
      { path: 'app/account/actions.ts', text: "'use server'\nexport async function a() {}" },
      { path: 'app/tasks/helpers.ts', text: 'export async function a() {}' },
    ]
    expect(unguardedActions(files)).toEqual(['app/tasks/actions.ts: 2 actions, 1 actionUser( calls'])
  })
})

describe('the source keeps inside the fences', () => {
  const files = sources('app', 'components', 'lib')

  it('reads the source', () => {
    expect(files.some((f) => f.path === 'lib/money.ts')).toBe(true)
    expect(files.some((f) => f.path === 'lib/access.ts')).toBe(true)
  })
  it('(a) only lib/schema.ts, lib/money.ts and lib/seed.ts name a money column', () => {
    expect(moneyLeaks(files)).toEqual([])
  })
  it('(b) rows are deleted only from the listed tables', () => {
    const proxy = join(ROOT, 'proxy.ts')
    const extra = existsSync(proxy) ? [{ path: 'proxy.ts', text: readFileSync(proxy, 'utf8') }] : []
    expect(forbiddenDeletes([...files, ...extra])).toEqual([])
  })
  it('(c) every page starts with requireUser( or requireProject(', () => {
    expect(unguardedPages(files)).toEqual([])
  })
  it('(d) every server action asks actionUser(', () => {
    expect(unguardedActions(files)).toEqual([])
  })
})
