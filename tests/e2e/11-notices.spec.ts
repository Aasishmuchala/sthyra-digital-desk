// Notices: the morning round (/api/health/morning) tells each person with a task due today or overdue, once a day,
// on their /notices page and as a count on the link to it, and skips whoever switched the morning email off; "Mark all
// as read" clears the count. Changes shared demo data: adds the day's morning notices and held emails for the seeded
// people with work due (Nikhil Verma, Meera Pillai and others) and marks Nikhil's read; Tara Menon's morning email is
// switched off for the round and back on after. Steps run in order.
import type { Page } from '@playwright/test'
import { expect, person, row, rows, test, until, userId } from './fixtures'
import { BASE, CRON_SECRET } from './env'

test.describe.configure({ mode: 'serial' })

const unread = async (name: string) => (await row<{ n: number }>('SELECT count(*) AS n FROM notices WHERE user_id = ? AND read_at IS NULL', await userId(name)))!.n
const digests = async (name: string) =>
  rows<{ title: string; body: string; href: string }>("SELECT title, body, href FROM notices WHERE user_id = ? AND kind = 'digest'", await userId(name))
/** The link to /notices on a page (in the bar, whatever its wording); its name carries the unread count. */
const noticesLink = (page: Page) => page.locator('a[href="/notices"]').first()
const TITLE = /^Your tasks for .+: \d+ due today, \d+ overdue$/

test('the morning round tells each person with work due, once, and not those who switched it off', async ({ as, playwright }) => {
  const tara = await as(person('member', 'Tara'))
  const api = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { Origin: BASE, 'x-desk-cron': CRON_SECRET } })
  try {
    expect((await row<{ n: number }>("SELECT count(*) AS n FROM notices WHERE kind = 'digest'"))!.n, 'no morning notices yet').toBe(0)
    // Tara has a task due today, but does not want the morning email.
    await tara.goto('/account', { waitUntil: 'networkidle' })
    const morning = tara.getByRole('form', { name: 'Morning email' })
    await morning.getByRole('checkbox').uncheck()
    await morning.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(morning.getByRole('status')).toHaveText('The morning email is off.')

    const res = await api.post('/api/health/morning')
    expect(res.status()).toBe(200)
    const body = (await res.json()) as { ok: boolean; results: { digest: { sent: number } } }
    expect(body.ok).toBe(true)
    expect(body.results.digest.sent).toBeGreaterThanOrEqual(3)

    // Overdue (Nikhil, Meera) and due today (Dev): one notice each, and one held email each.
    for (const name of ['Nikhil Verma', 'Meera Pillai', 'Dev Malhotra']) {
      const got = await digests(name)
      expect(got, name).toHaveLength(1)
      expect(got[0].title, name).toMatch(TITLE)
      expect(got[0].href).toBe('/tasks?who=me')
    }
    expect((await digests('Nikhil Verma'))[0].body).toContain('Fix form validation on the enquiry page')
    expect((await digests('Dev Malhotra'))[0].body).toContain('Set up December ad sets')
    expect((await row<{ n: number }>("SELECT count(*) AS n FROM outbox o JOIN users u ON u.email = o.to_email WHERE u.name = 'Nikhil Verma' AND o.kind = 'digest' AND o.status = 'held'"))!.n).toBe(1)
    // Nothing due or late for Zoya and Kabir; Tara switched it off.
    for (const name of ['Zoya Fernandes', 'Kabir Sethi', 'Tara Menon']) expect(await digests(name), name).toEqual([])
    expect(body.results.digest.sent).toBe((await row<{ n: number }>("SELECT count(*) AS n FROM notices WHERE kind = 'digest'"))!.n)

    // A second round the same day sends nothing more.
    const again = await api.post('/api/health/morning')
    expect(await again.json()).toEqual({ ok: true, results: { digest: { sent: 0 } } })
    expect(await digests('Nikhil Verma')).toHaveLength(1)
  } finally {
    await api.dispose()
    // Tara's morning email back on, as the demo starts. (Her own Account page does it; the row is checked.)
    await tara.goto('/account', { waitUntil: 'networkidle' })
    const morning = tara.getByRole('form', { name: 'Morning email' })
    await morning.getByRole('checkbox').check()
    await morning.getByRole('button', { name: 'Save', exact: true }).click()
    await until(async () => (await row<{ digest: number }>("SELECT digest FROM users WHERE name = 'Tara Menon'"))!.digest, (d) => d === 1, "Tara's morning email to be on")
  }
})

test("the notice shows on the person's notices page and as a count on the link to it", async ({ as }) => {
  const nikhil = await as(person('member', 'Nikhil'))
  const n = await unread('Nikhil Verma')
  expect(n).toBeGreaterThanOrEqual(1)
  await nikhil.goto('/dashboard', { waitUntil: 'networkidle' })
  await expect(noticesLink(nikhil)).toHaveAccessibleName(new RegExp(`\\b${n}\\b`))
  await noticesLink(nikhil).click()
  await nikhil.waitForURL((u) => u.pathname === '/notices')
  const title = (await digests('Nikhil Verma'))[0].title
  const item = nikhil.locator('main article').filter({ hasText: title })
  await expect(item).toBeVisible()
  await expect(item).toContainText('New')
  await expect(item).toContainText('Fix form validation on the enquiry page')
  await expect(item.getByRole('link', { name: title })).toHaveAttribute('href', '/tasks?who=me')
  // Someone with nothing new has no count.
  const zoya = await as(person('member', 'Zoya'))
  expect(await unread('Zoya Fernandes')).toBe(0)
  await zoya.goto('/notices', { waitUntil: 'networkidle' })
  await expect(noticesLink(zoya)).not.toHaveAccessibleName(/\d/)
  await expect(zoya.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0)
})

test('"Mark all as read" clears the notices and the count, for that person only', async ({ as }) => {
  const nikhil = await as(person('member', 'Nikhil'))
  await nikhil.goto('/notices', { waitUntil: 'networkidle' })
  expect(await unread('Nikhil Verma')).toBeGreaterThan(0)
  const meeraBefore = await unread('Meera Pillai')
  expect(meeraBefore).toBeGreaterThan(0)
  await nikhil.getByRole('button', { name: 'Mark all as read' }).click()
  await until(() => unread('Nikhil Verma'), (x) => x === 0, 'every notice to be read')
  await expect(nikhil.locator('main')).toContainText('You have read everything.')
  await expect(nikhil.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0)
  await expect(nikhil.locator('main article').filter({ hasText: 'New' })).toHaveCount(0)
  await expect(noticesLink(nikhil)).not.toHaveAccessibleName(/\d/)
  // Only his own: Meera's are untouched.
  expect(await unread('Meera Pillai')).toBe(meeraBefore)
  // (The read notice stays on his page.)
  await expect(nikhil.locator('main article')).not.toHaveCount(0)
})
