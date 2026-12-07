// A private Postgres for this project on this Mac (port 54340), so the tool can be run and tested without the cloud.
// Usage: node scripts/local-pg.mjs up | down | reset <database>
// It never touches any other Postgres on the machine. Data lives in .pg/ (git-ignored).
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, '.pg')
const PORT = process.env.DESK_PG_PORT ?? '54340'
const bin = ['/opt/homebrew/opt/postgresql@17/bin', '/usr/local/opt/postgresql@17/bin', '/usr/lib/postgresql/17/bin'].find((b) => existsSync(join(b, 'initdb')))
if (!bin) { console.error('Postgres 17 was not found. Install it with: brew install postgresql@17'); process.exit(1) }
// macOS refuses to start Postgres without a valid locale in the environment.
const sh = (cmd, args, opts = {}) => spawnSync(join(bin, cmd), args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'en_US.UTF-8' }, ...opts })
const running = () => sh('pg_ctl', ['-D', dir, 'status']).status === 0
const psql = (db, q) => sh('psql', ['-h', '127.0.0.1', '-p', PORT, '-d', db, '-v', 'ON_ERROR_STOP=1', '-Atc', q])

function up() {
  if (!existsSync(join(dir, 'PG_VERSION'))) {
    const r = sh('initdb', ['-D', dir, '-A', 'trust', '-E', 'UTF8', '--locale=C'])
    if (r.status !== 0) { console.error(r.stderr); process.exit(1) }
    appendFileSync(join(dir, 'postgresql.conf'), `\nport = ${PORT}\nlisten_addresses = '127.0.0.1'\nunix_socket_directories = ''\nfsync = on\n`)
    writeFileSync(join(dir, 'pg_hba.conf'), 'host all all 127.0.0.1/32 trust\n')
  }
  if (!running()) {
    const r = sh('pg_ctl', ['-D', dir, '-l', join(dir, 'server.log'), '-w', 'start'])
    if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1) }
  }
  for (const db of ['ddesk', 'ddesk_test']) {
    if (psql('postgres', `select 1 from pg_database where datname = '${db}'`).stdout.trim() !== '1') psql('postgres', `create database ${db}`)
  }
  console.log(`Postgres is up on 127.0.0.1:${PORT} (databases ddesk and ddesk_test).`)
}
const [, , what, name] = process.argv
if (what === 'up') up()
else if (what === 'down') { if (running()) sh('pg_ctl', ['-D', dir, '-m', 'fast', '-w', 'stop']); console.log('Postgres is stopped.') }
else if (what === 'reset') {
  if (!/^ddesk(_[a-z0-9]+)?$/.test(name ?? '')) { console.error('Name a database: ddesk or ddesk_test (or ddesk_<something>).'); process.exit(1) }
  up(); psql('postgres', `drop database if exists ${name} with (force)`); psql('postgres', `create database ${name}`); console.log(`${name} is empty again.`)
} else { console.error('Usage: node scripts/local-pg.mjs up | down | reset <database>'); process.exit(1) }
