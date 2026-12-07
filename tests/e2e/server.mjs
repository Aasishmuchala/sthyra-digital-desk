// Starts the desk for the browser tests: a fresh demo desk in its own data folder, on port 4217, from the
// existing `.next` build (this script builds nothing). Playwright's webServer runs it, twice: once as the demo
// desk and once (DESK_TEST_EMPTY=1, port 4218) as a new installation with no people, for /setup.
//   DESK_APP_DIR        the app folder whose build to serve (default: this repo)
//   DESK_DIST           the build folder in it, as next.config.ts reads it (default `.next`; `.next-test` for a
//                       build of your own beside the owner's)
//   DESK_TEST_DATA_DIR  the throwaway data folder (default: <repo>/.data-test/demo); wiped on every start
//   DESK_TEST_PORT      the port (default 4217)
//   DESK_TEST_EMPTY=1   start with no people (DESK_DEMO unset)
//   DESK_TEST_PG        the Postgres to use (default: scripts/local-pg.mjs's, postgres://127.0.0.1:54340; started here)
//   DESK_TEST_DB        its database (default ddesk_test, or ddesk_testempty with DESK_TEST_EMPTY=1); EMPTIED on every
//                       start (`node scripts/local-pg.mjs reset <name>`), so never the owner's `ddesk`
//   DESK_CRON_SECRET    passed on, for the timed routes under /api/health (the x-desk-cron header)
//   CRON_SECRET         passed on, for the same routes as Vercel Cron calls them (Authorization: Bearer)
//   DESK_SETUP_CODE     passed on, for /setup on the empty server (unset: /setup refuses, as in production)
// Email and public-address settings from the shell are dropped, so every email is held in the outbox.
// It refuses to start when the build does not read DESK_DATA_DIR: such a build would write to the real .data.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const app = process.env.DESK_APP_DIR ? resolve(process.env.DESK_APP_DIR) : root
const data = process.env.DESK_TEST_DATA_DIR ? resolve(process.env.DESK_TEST_DATA_DIR) : join(root, '.data-test', 'demo')
const port = process.env.DESK_TEST_PORT ?? '4217'
const empty = process.env.DESK_TEST_EMPTY === '1'
// 4217 and 4218, and two more pairs so that two more desks can run beside the first, each with a database and a data
// folder of its own (DESK_TEST_PORT, DESK_TEST_EMPTY_PORT, DESK_TEST_DB, DESK_TEST_EMPTY_DB, DESK_TEST_DATA_DIR).
const TEST_PORTS = ['4217', '4218', '4227', '4228', '4237', '4238']
if (!TEST_PORTS.includes(port)) stop(`The tests run their servers on ${TEST_PORTS.join(', ')} only, not ${port}.`)

function stop(why) {
  console.error(`[desk tests] ${why}`)
  process.exit(1)
}

if (data === join(app, '.data') || data === join(root, '.data')) stop('The test data folder must not be the real .data folder.')
const dist = process.env.DESK_DIST || '.next'
const server = join(app, dist, 'server')
if (!existsSync(join(app, dist, 'BUILD_ID'))) stop(`No build in ${app}/${dist}. Run \`DESK_DIST=${dist} npx next build\` there first.`)

function mentions(dir, word) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (mentions(p, word)) return true
    } else if (name.endsWith('.js') && readFileSync(p, 'utf8').includes(word)) return true
  }
  return false
}
if (!mentions(server, 'DESK_DATA_DIR')) {
  stop(`The build in ${app}/${dist} does not read DESK_DATA_DIR, so it would change the real .data. Rebuild it first.`)
}

// DESK_TEST_URL (demo desk only): a hosted database instead of the local one, for checking the desk against the
// real service. It must be a throwaway login named ddesk_check..., handed over empty: nothing here empties it.
const hosted = empty ? '' : (process.env.DESK_TEST_URL ?? '')
let databaseUrl
if (hosted) {
  let who = ''
  try {
    who = decodeURIComponent(new URL(hosted).username)
  } catch {
    stop('DESK_TEST_URL is not a connection string.')
  }
  if (!/^ddesk_check/.test(who)) stop('DESK_TEST_URL must sign in as a throwaway ddesk_check login, never the real one.')
  databaseUrl = hosted
} else {
  const pg = process.env.DESK_TEST_PG ?? 'postgres://127.0.0.1:54340'
  const db = process.env.DESK_TEST_DB ?? (empty ? 'ddesk_testempty' : 'ddesk_test')
  if (!/^ddesk_[a-z0-9]+$/.test(db)) stop(`The test database must be a throwaway ddesk_<name>, not ${db}.`)
  // The database the app makes its tables (and, with DESK_DEMO, the demo desk) in on its first query, emptied first.
  const reset = spawnSync(process.execPath, [join(app, 'scripts', 'local-pg.mjs'), 'reset', db], { cwd: app, encoding: 'utf8' })
  if (reset.status !== 0) stop(`Could not empty the database ${db}: ${reset.stderr || reset.stdout}`)
  databaseUrl = `${pg}/${db}`
}

rmSync(data, { recursive: true, force: true })

const env = { ...process.env, DESK_DIST: dist, DESK_INSECURE_COOKIES: '1', DESK_DATA_DIR: data, DATABASE_URL: databaseUrl, PORT: port, NODE_ENV: 'production' }
delete env.DESK_TEST_URL
for (const key of ['VERCEL', 'DESK_DEMO', 'DESK_PUBLIC_URL', 'SMTP_URL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'DESK_STORAGE']) delete env[key]
if (!empty) env.DESK_DEMO = '1'
const child = spawn(join(app, 'node_modules', '.bin', 'next'), ['start', '-p', port], { cwd: app, stdio: 'inherit', env })
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig))
child.on('exit', (code) => process.exit(code ?? 0))
