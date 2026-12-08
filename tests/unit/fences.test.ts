// Fences read the source, not the database. They fail when:
//   (a) a money column is named outside lib/schema.ts, lib/money.ts and lib/seed.ts;
//   (b) a DELETE FROM names a table outside the short list of tables whose rows may go;
//   (c) a page under app/ starts without requireUser( or requireProject( (sign-in, setup, reset and / excepted);
//   (d) a 'use server' file under app/ has more exported actions than actionUser( calls (the doors excepted);
//   (e) an action file's refresh leaves out a page that lists what it changed (the table REFRESHES).
//   (f) the upload list (.vercelignore) leaves out something the hosted build reads.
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

/** One action's text: from `export async function <name>(` to the next export, or the whole file when `name` is null. */
function actionText(text: string, name: string | null): string | null {
  if (name === null) return text
  const start = text.indexOf(`export async function ${name}(`)
  if (start < 0) return null
  const next = text.indexOf('\nexport ', start + 1)
  return next < 0 ? text.slice(start) : text.slice(start, next)
}

/** What an action file's refresh must name: in the file's `done` helper (action null) or in one action's call of it
 * (an option such as `lists: true`). `absent`: what it must not hold. */
type Refresh = { file: string; action: string | null; names: string[]; absent?: string[] }
const STAGE_ACTIONS = ['addStageTo', 'renameStageNow', 'moveStageTo', 'skipStageNow']
const REFRESHES: Refresh[] = [
  // Status, details and people change what /tasks, /calendar and /team show (the `lists` option names all three).
  ...['setStatus', 'saveProject', 'addPerson', 'removePerson'].map((action) => ({ file: 'app/projects/actions.ts', action, names: ['lists: true'] })),
  { file: 'app/projects/actions.ts', action: null, names: ["revalidatePath('/tasks')", "revalidatePath('/calendar')", "revalidatePath('/team')"] },
  { file: 'app/tasks/actions.ts', action: null, names: ["revalidatePath('/tasks')", "revalidatePath('/calendar')", "revalidatePath('/team')", "revalidatePath('/dashboard')"] },
  // A Stage's name shows on the Tasks screen.
  ...STAGE_ACTIONS.map((action) => ({ file: 'app/projects/[code]/workstream-actions.ts', action, names: ['tasks: true'] })),
  // An invite or a resend puts an email in the outbox.
  { file: 'app/team/actions.ts', action: null, names: ["revalidatePath('/team')", "revalidatePath('/settings/outbox')"] },
  // The Client's page by its route, never by a path built from what the browser sent; the Enquiry form lists Contacts.
  { file: 'app/clients/actions.ts', action: null, names: ["revalidatePath('/clients/[id]', 'page')", "revalidatePath('/enquiries')"], absent: ['revalidatePath(`'] },
  ...['addContact', 'updateContact', 'archiveContact'].map((action) => ({ file: 'app/clients/actions.ts', action, names: ['enquiries: true'] })),
  // The Won dialog reads each Template's default kind.
  { file: 'app/settings/templates/actions.ts', action: null, names: ["revalidatePath('/enquiries')"] },
]

function missingRefreshes(files: Source[], table: Refresh[]): string[] {
  const out: string[] = []
  for (const r of table) {
    const where = `${r.file}${r.action ? ` ${r.action}` : ''}`
    const file = files.find((f) => f.path === r.file)
    const text = file ? actionText(file.text, r.action) : null
    if (text === null) {
      out.push(`${where}: not found`)
      continue
    }
    for (const n of r.names) if (!text.includes(n)) out.push(`${where}: ${n}`)
    for (const n of r.absent ?? []) if (text.includes(n)) out.push(`${where}: has ${n}`)
  }
  return out
}

// What the hosted build cannot do without, at the top of the project.
const NEEDED = ['app', 'components', 'lib', 'proxy.ts', 'next.config.ts', 'package.json', 'package-lock.json', 'tsconfig.json', 'vercel.json']

/**
 * (f) What is wrong with an upload list. A line without a slash at its start leaves out every folder and file of that
 * name, wherever it is: so it may not be a name used inside app/, components/ or lib/ (`names`). No line may leave out
 * what the build needs. And a .ts file at the top that is still sent (`rootFiles`; the build's type check reads every
 * one) may not import from a folder that is left out.
 */
function uploadFaults(list: string, names: Set<string>, rootFiles: Source[]): string[] {
  const lines = list.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('!'))
  const bare = (l: string) => l.replace(/^\//, '').replace(/\/$/, '')
  const like = (l: string, name: string) => new RegExp(`^${bare(l).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`).test(name)
  const leftOut = (name: string) => lines.some((l) => like(l, name))
  const out: string[] = []
  for (const l of lines) {
    if (!l.startsWith('/')) for (const n of names) if (like(l, n)) out.push(`"${l}" also leaves out ${n} inside the code: start the line with a slash`)
  }
  for (const n of NEEDED) if (leftOut(n)) out.push(`${n} is left out, and the build needs it`)
  for (const f of rootFiles) {
    if (leftOut(f.path)) continue
    for (const m of f.text.matchAll(/from\s+['"]\.\/([^/'"]+)\//g)) if (leftOut(m[1])) out.push(`${f.path} is sent but imports from ${m[1]}/, which is left out`)
  }
  return out
}

/** The name of every folder and file under the given folders. */
function namesUnder(...dirs: string[]): Set<string> {
  const out = new Set<string>()
  const walk = (abs: string) => {
    for (const name of readdirSync(abs)) {
      out.add(name)
      const p = join(abs, name)
      if (statSync(p).isDirectory()) walk(p)
    }
  }
  for (const d of dirs) if (existsSync(join(ROOT, d))) walk(join(ROOT, d))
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

  it('(e) an action file whose refresh leaves out a page', () => {
    const files = [
      { path: 'app/x/actions.ts', text: "const done = () => { revalidatePath('/x'); revalidatePath(`/x/${id}`) }\nexport async function a() { done({ lists: true }) }\nexport async function b() { done() }" },
    ]
    const table: Refresh[] = [
      { file: 'app/x/actions.ts', action: null, names: ["revalidatePath('/x')", "revalidatePath('/y')"], absent: ['revalidatePath(`'] },
      { file: 'app/x/actions.ts', action: 'a', names: ['lists: true'] },
      { file: 'app/x/actions.ts', action: 'b', names: ['lists: true'] },
      { file: 'app/x/actions.ts', action: 'c', names: [] },
      { file: 'app/z/actions.ts', action: null, names: [] },
    ]
    expect(missingRefreshes(files, table)).toEqual([
      "app/x/actions.ts: revalidatePath('/y')",
      'app/x/actions.ts: has revalidatePath(`',
      'app/x/actions.ts b: lists: true',
      'app/x/actions.ts c: not found',
      'app/z/actions.ts: not found',
    ])
  })

  it('(f) an upload list that leaves out part of the app', () => {
    const names = new Set(['design', 'page.tsx', 'ThemeGrid.tsx', 'tasks'])
    const root: Source[] = [
      { path: 'playwright.config.ts', text: "import { BASE } from './tests/e2e/env'" },
      { path: 'next.config.ts', text: "import type { NextConfig } from 'next'" },
    ]
    expect(uploadFaults('# notes\nnode_modules\n.next-*\n!.env.example\n/design\n/tests\n/playwright.config.ts\n', names, root)).toEqual([])
    // A bare name is every folder of that name: the mock-ups at the top, and the Themes page under app/.
    expect(uploadFaults('design\n', names, root)).toEqual(['"design" also leaves out design inside the code: start the line with a slash'])
    expect(uploadFaults('*.tsx\n', names, root).length).toBe(2)
    // The tests left out while a settings file that imports from them is still sent.
    expect(uploadFaults('/tests\n', names, root)).toEqual(['playwright.config.ts is sent but imports from tests/, which is left out'])
    expect(uploadFaults('/lib\npackage.json\n', names, root)).toEqual(['lib is left out, and the build needs it', 'package.json is left out, and the build needs it'])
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
  it('(e) each action refreshes every page that lists what it changed', () => {
    expect(missingRefreshes(files, REFRESHES)).toEqual([])
  })
  it('(f) the upload list leaves out nothing the hosted build reads', () => {
    const rootFiles = readdirSync(ROOT)
      .filter((name) => /\.(ts|tsx|mts)$/.test(name) && statSync(join(ROOT, name)).isFile())
      .map((name) => ({ path: name, text: readFileSync(join(ROOT, name), 'utf8') }))
    expect(rootFiles.some((f) => f.path === 'next.config.ts')).toBe(true)
    expect(uploadFaults(readFileSync(join(ROOT, '.vercelignore'), 'utf8'), namesUnder('app', 'components', 'lib'), rootFiles)).toEqual([])
  })
})
