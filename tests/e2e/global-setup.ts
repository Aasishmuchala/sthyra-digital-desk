// Runs once, after the web server is up (Playwright starts webServer before globalSetup, which is why the data folder
// is wiped by tests/e2e/server.mjs rather than here: wiping here would pull the database from under a running server).
// The first request opens the database, which seeds the demo desk and writes accounts.json. A hosted desk
// (DESK_HOSTED_URL) was seeded when it was made: its accounts.json must already be in DESK_TEST_DATA_DIR.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BASE, DATA_DIR, HOSTED } from './env'

/** The demo desk's people who can sign in: 11 are seeded, and Aditi Bose has only an unused invite. */
const PEOPLE = 10

export default async function globalSetup(): Promise<void> {
  const res = await fetch(`${BASE}/sign-in`)
  if (res.status !== 200) throw new Error(`The ${HOSTED ? 'hosted desk' : 'test server'} answered ${res.status} on ${BASE}/sign-in.`)
  const file = join(DATA_DIR, 'accounts.json')
  if (!HOSTED) for (let i = 0; i < 50 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 200))
  if (!existsSync(file)) {
    throw new Error(HOSTED
      ? `No demo accounts at ${file}: put the hosted desk's accounts.json there (DESK_TEST_DATA_DIR names the folder).`
      : `No demo accounts at ${file}. Is DESK_DEMO=1 reaching the server?`)
  }
  const people = (JSON.parse(readFileSync(file, 'utf8')) as { people: unknown[] }).people
  if (!Array.isArray(people) || people.length !== PEOPLE) {
    throw new Error(`The demo accounts file at ${file} holds ${Array.isArray(people) ? people.length : 'no'} people, not ${PEOPLE}.`)
  }
}
