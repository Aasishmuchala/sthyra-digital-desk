// Sign-in limits. 10 wrong passwords lock that address for that sender (every test browser is the same sender),
// after which even the right password is refused while others still sign in; only the first 5 failures per sender
// are written to the activity log; and 30 failures from one sender shut it out for everyone. The lock tables
// (sign_in_tries, limit_hits) are cleared before and after each test, so earlier specs' failures do not count here
// and nothing here reaches a later spec or the next run. Changes shared demo data: adds Leela Nair, the address
// that is locked. Steps run in order.
import { createHash } from 'node:crypto'
import { addPerson, expect, followSetPasswordLink, goodPassword, newSession, person, refusedSignIn, row, test, until, userId, write } from './fixtures'

test.describe.configure({ mode: 'serial' })

const LEELA = { name: 'Leela Nair', email: 'leela.nair@studio-test.example', password: goodPassword() }
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const clearLocks = async () => {
  await write('DELETE FROM sign_in_tries')
  await write('DELETE FROM limit_hits')
}
/** Failures counted against one address (lib/auth.ts keys them by the sha256 of the address). */
const failuresOf = async (email: string) => (await row<{ n: number }>('SELECT count(*) AS n FROM limit_hits WHERE key = ?', `sign-in-fail:${sha(email)}`))!.n
/** Failures counted against this machine as a sender. */
const senderFailures = async () => (await row<{ n: number }>("SELECT count(*) AS n FROM limit_hits WHERE key LIKE 'sign-in-fail-from:%'"))!.n
const logged = async (email: string) => (await row<{ n: number }>("SELECT count(*) AS n FROM activity WHERE what = 'Sign-in failed' AND detail = ?", email))!.n
const sessionsOf = async (name: string) => (await row<{ n: number }>('SELECT count(*) AS n FROM sessions WHERE user_id = ?', await userId(name)))!.n

test.beforeAll(async ({ browser }) => {
  const issues: string[] = []
  const admin = await newSession(browser, issues, person('admin'))
  const joined = await followSetPasswordLink(browser, issues, await addPerson(admin, { name: LEELA.name, email: LEELA.email, level: 'member' }), LEELA.password)
  await joined.context().close()
  await admin.context().close()
  expect(issues).toEqual([])
})
test.beforeEach(clearLocks)
test.afterEach(clearLocks)

test('10 wrong passwords lock that address; the right one is then refused; others still sign in', async ({ as, stranger }) => {
  const page = await stranger()
  const loggedBefore = await logged(LEELA.email)
  const sessionsBefore = await sessionsOf(LEELA.name)
  for (let i = 1; i <= 10; i++) {
    await refusedSignIn(page, LEELA.email, `${LEELA.password}-wrong-${i}`)
    await until(() => failuresOf(LEELA.email), (n) => n === i, `wrong try ${i} to be counted`)
  }
  // Only the first 5 failures from this sender are written down.
  expect((await logged(LEELA.email)) - loggedBefore).toBe(5)

  // Locked: the right password gets the same answer and no session.
  await refusedSignIn(page, LEELA.email, LEELA.password)
  expect(await sessionsOf(LEELA.name), 'no new session').toBe(sessionsBefore)
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  expect(new URL(page.url()).pathname).toBe('/sign-in')

  // Someone else, from the same machine, signs in as usual.
  const zoya = await as(person('member', 'Zoya'))
  expect(new URL(zoya.url()).pathname).toBe('/dashboard')

  // With the lock lifted, the same right password works: the refusal above was the lock, not the password.
  await clearLocks()
  const back = await as(LEELA)
  expect(new URL(back.url()).pathname).toBe('/dashboard')
})

test('30 failed sign-ins from one sender shut that sender out, even for the right password of someone else', async ({ as, stranger }) => {
  const page = await stranger()
  const sessionsBefore = await sessionsOf(LEELA.name)
  // Spread over many unknown addresses, so no single address reaches its own lock first.
  for (let i = 1; i <= 30; i++) {
    await refusedSignIn(page, `flood-${i}@nowhere.example`, 'not-a-password-at-all')
    await until(senderFailures, (n) => n === i, `failure ${i} to be counted`)
  }
  await refusedSignIn(page, LEELA.email, LEELA.password)
  expect(await sessionsOf(LEELA.name), 'no new session').toBe(sessionsBefore)
  // Lifted, the same sign-in works.
  await clearLocks()
  const ok = await as(LEELA)
  expect(new URL(ok.url()).pathname).toBe('/dashboard')
})
