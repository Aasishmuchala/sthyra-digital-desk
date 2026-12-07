// The Enquiries screen (app/enquiries/page.tsx): the tiles, the board by Stage with each Enquiry's value, the panel
// on '?e=<id>', "New enquiry" on '?new=<clientId>', "Move to <Stage>", "Mark as Lost" asking for a reason, and
// "Mark as Won" making the Project and going to its page. Only Admins and Managers reach the page.
// Changes shared demo data: Banyan Schools' "Positioning and website" moves to Proposal sent; Halcyon Hotels'
// "New website and identity" is Won and becomes SD-26-016 (Website and Branding, both Fixed-scope), so Halcyon Hotels
// is Active from here on. Steps run in order.
import type { Page } from '@playwright/test'
import { expect, person, row, rows, test, until, userId } from './fixtures'

test.describe.configure({ mode: 'serial' })

const main = (page: Page) => page.locator('main')
/** A Stage column, by the start of its name ('New, 1 enquiry'; 'Won, 4 enquiries since October'). */
const lane = (page: Page, stage: string) => main(page).getByRole('region', { name: new RegExp(`^${stage}, \\d+ enquir`) })
/** The card in a column whose title is `title`. */
const card = (page: Page, stage: string, title: string) =>
  lane(page, stage).locator('.card').filter({ has: page.getByRole('link', { name: title, exact: true }) })
/** The open Enquiry's panel, named by its title. */
const panel = (page: Page, title: string) => main(page).getByRole('region', { name: title, exact: true })

const enquiry = (title: string) =>
  row<{ id: string; stage: string; proposal_sent_on: string | null; decided_on: string | null; lost_reason: string | null; client_id: string }>(
    'SELECT id, stage, proposal_sent_on, decided_on, lost_reason, client_id FROM enquiries WHERE title = ?',
    title,
  )

/** The first day of this calendar quarter, in India: Won and Lost show only what was decided since then. */
function quarterStart(): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const m = Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3 + 1
  return `${day.slice(0, 4)}-${String(m).padStart(2, '0')}-01`
}

// The mock-up's eight, by the Stage the seed gives them, with their Expected values as the screen writes them.
const OPEN = [
  ['New', 'New website and identity', '₹9,00,000'],
  ['Discovery', 'Positioning and website', '₹6,50,000'],
  ['Proposal sent', 'Monthly social media', '₹1,20,000 a month'],
  ['Proposal sent', 'Lead generation ads', '₹2,00,000 a month'],
] as const
const DECIDED = [
  ['Won', 'Festive campaign', '₹4,50,000'],
  ['Won', 'Investor site', '₹5,50,000'],
  ['Lost', 'Patient app design', '₹8,00,000'],
  ['Lost', 'Diwali campaign', '₹5,00,000'],
] as const

test('the board shows the seeded Enquiries under their Stages with their values, and the Admin sees the open value', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/enquiries', { waitUntil: 'networkidle' })
  await expect(main(admin).getByRole('heading', { level: 1, name: 'Enquiries' })).toBeVisible()
  for (const stage of ['New', 'Discovery', 'Proposal sent', 'Won', 'Lost']) await expect(lane(admin, stage)).toBeVisible()

  for (const [stage, title, value] of OPEN) {
    await expect(card(admin, stage, title), `${title} under ${stage}`).toHaveCount(1)
    await expect(card(admin, stage, title)).toContainText(value)
  }
  // Won and Lost hold what was decided since the quarter began (the seed's dates move with the real day).
  const since = quarterStart()
  for (const [stage, title, value] of DECIDED) {
    const e = (await enquiry(title))!
    if (e.decided_on! >= since) {
      await expect(card(admin, stage, title), `${title} under ${stage}`).toHaveCount(1)
      await expect(card(admin, stage, title)).toContainText(value)
      await expect(card(admin, stage, title).locator(stage === 'Won' ? '.chip.gold' : '.chip.mute')).toHaveText(new RegExp(`^${stage} `))
      if (title === 'Festive campaign') {
        await expect(card(admin, stage, title).getByRole('link', { name: 'SD-26-015 Festive campaign' })).toHaveAttribute('href', '/projects/SD-26-015')
      }
    } else {
      await expect(card(admin, stage, title)).toHaveCount(0)
    }
  }

  // The tiles: the open count, the open value (one-time and a month), and Won and Lost since the quarter began.
  const decided = await rows<{ stage: string; n: number }>(
    "SELECT stage, count(*) AS n FROM enquiries WHERE archived_at IS NULL AND stage IN ('won', 'lost') AND decided_on >= ? GROUP BY stage",
    since,
  )
  const open = (await row<{ n: number }>("SELECT count(*) AS n FROM enquiries WHERE archived_at IS NULL AND stage IN ('new', 'discovery', 'proposal_sent')"))!.n
  const tile = (words: string) => main(admin).locator('.count').filter({ hasText: words })
  await expect(tile('Open enquiries').locator('b')).toHaveText(String(open).padStart(2, '0'))
  await expect(tile('Open expected value · one-time').locator('b')).toHaveText('₹15,50,000')
  await expect(tile('Open expected value · a month').locator('b')).toHaveText('₹3,20,000')
  for (const [stage, words] of [['won', 'Won since '], ['lost', 'Lost since ']]) {
    const n = decided.find((d) => d.stage === stage)?.n ?? 0
    await expect(tile(words).locator('b')).toHaveText(String(n).padStart(2, '0'))
  }
  // A Project exists only by winning an Enquiry.
  await expect(main(admin).getByRole('button', { name: 'New project' })).toHaveCount(0)
  await expect(main(admin).getByRole('link', { name: 'New project' })).toHaveCount(0)
})

test('a Manager moves Banyan Schools to Proposal sent, and "Mark as Lost" without a reason is refused', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/enquiries', { waitUntil: 'networkidle' })
  // The company's open value is the Admin's alone.
  await expect(main(meera).getByText('Open expected value · one-time')).toHaveCount(0)
  await expect(main(meera).locator('.count').filter({ hasText: 'Open enquiries' })).toBeVisible()

  const title = 'Positioning and website'
  const before = (await enquiry(title))!
  expect(before).toMatchObject({ stage: 'discovery', proposal_sent_on: null })
  await card(meera, 'Discovery', title).getByRole('link', { name: title, exact: true }).click()
  await meera.waitForURL((u) => u.searchParams.get('e') === before.id)
  const p = panel(meera, title)
  await expect(p).toBeVisible()
  await expect(p.locator('.eyebrow').getByRole('link', { name: 'Banyan Schools', exact: true })).toHaveAttribute('href', `/clients/${before.client_id}`)
  await expect(p.locator('dd.num')).toHaveText('₹6,50,000')
  await expect(p).toContainText('The Expected value of ₹6,50,000 becomes the Agreed value unless you change it.')
  await expect(p).toContainText("Asks for a reason. The enquiry stays on Banyan Schools' record with that reason.")

  await p.getByRole('button', { name: 'Move to Proposal sent' }).click()
  const moved = await until(() => enquiry(title), (e) => e?.stage === 'proposal_sent', 'Banyan Schools to reach Proposal sent')
  expect(moved!.proposal_sent_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  await expect(card(meera, 'Proposal sent', title)).toHaveCount(1)
  await expect(card(meera, 'Discovery', title)).toHaveCount(0)
  // Proposal sent is the last open Stage: nothing to move to, and the panel still offers to close it.
  await expect(p.getByRole('button', { name: /^Move to / })).toHaveCount(0)

  await p.getByRole('button', { name: 'Mark as Lost' }).click()
  const lost = meera.getByRole('dialog', { name: 'Mark as Lost' })
  await expect(lost).toBeVisible()
  await expect(lost.getByLabel('Reason', { exact: true })).toHaveValue('')
  await lost.getByRole('button', { name: 'Close as Lost' }).click()
  await expect(lost.getByRole('alert')).toContainText('Give a reason of 3 to 500 characters.')
  expect(await enquiry(title)).toMatchObject({ stage: 'proposal_sent', lost_reason: null, decided_on: null })
  await lost.getByRole('button', { name: 'Cancel' }).click()
  await expect(lost).toBeHidden()
})

test('"New enquiry" opens with the Client from the address and shows only its Contacts', async ({ as }) => {
  const admin = await as(person('admin'))
  const halcyon = (await row<{ id: string }>('SELECT id FROM clients WHERE name = ?', 'Halcyon Hotels'))!.id
  await admin.goto(`/enquiries?new=${halcyon}`, { waitUntil: 'networkidle' })
  const dialog = admin.getByRole('dialog', { name: 'New enquiry' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Client', { exact: true })).toHaveValue(halcyon)
  const contact = dialog.getByLabel('Contact', { exact: true })
  await expect(contact.locator('option')).toHaveText(['No contact', 'Anjali Menon · General manager'])
  // Every Enquiry needs a Category: the library's own words come back, and nothing is added.
  const count = async () => (await row<{ n: number }>('SELECT count(*) AS n FROM enquiries'))!.n
  const n = await count()
  await dialog.getByLabel('Title', { exact: true }).fill('A test that is never saved')
  await dialog.getByRole('button', { name: 'Add enquiry' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Choose at least one category.')
  expect(await count()).toBe(n)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
})

test('"Mark as Won" on Halcyon Hotels makes SD-26-016 and goes to it; the Enquiry reads Won in gold and the Client Active', async ({ as }) => {
  const admin = await as(person('admin'))
  const title = 'New website and identity'
  const e = (await enquiry(title))!
  expect(e.stage).toBe('new')
  await admin.goto(`/enquiries?e=${e.id}`, { waitUntil: 'networkidle' })
  const p = panel(admin, title)
  await expect(p).toContainText('Creates the project with one workstream per category (Branding, Website), each started from its template.')

  await p.getByRole('button', { name: 'Mark as Won' }).click()
  const won = admin.getByRole('dialog', { name: 'Mark as Won' })
  await expect(won).toBeVisible()
  await expect(won.getByLabel('Project name', { exact: true })).toHaveValue(title)
  for (const category of ['Website', 'Branding']) {
    const group = won.getByRole('group', { name: category, exact: true })
    await expect(group.getByLabel('Fixed-scope', { exact: true })).toBeChecked()
    await group.getByLabel('Fixed-scope', { exact: true }).check()
  }
  await expect(won.getByLabel('Agreed value', { exact: true })).toHaveValue('900000')
  await expect(won.getByLabel('a month', { exact: true })).not.toBeChecked()
  await expect(won.getByLabel('Manager', { exact: true })).toHaveValue(await userId('Ishaan Rao'))
  await expect(won.getByLabel('Start date', { exact: true })).not.toHaveValue('')
  await expect(won.getByLabel('Target date', { exact: true })).toHaveValue('')
  await Promise.all([
    admin.waitForURL((u) => u.pathname === '/projects/SD-26-016', { timeout: 15_000 }),
    won.getByRole('button', { name: 'Create the project' }).click(),
  ])
  await expect(main(admin).getByRole('heading', { level: 1, name: title })).toBeVisible()

  const project = (await row<{ id: string; name: string; status: string }>("SELECT id, name, status FROM projects WHERE code = 'SD-26-016'"))!
  expect(project).toMatchObject({ name: title, status: 'active' })
  const workstreams = await rows<{ category: string; kind: string }>('SELECT category, kind FROM workstreams WHERE project_id = ? ORDER BY category', project.id)
  expect(workstreams).toEqual([{ category: 'branding', kind: 'fixed' }, { category: 'website', kind: 'fixed' }])
  expect(await enquiry(title)).toMatchObject({ stage: 'won' })

  await admin.goto('/enquiries', { waitUntil: 'networkidle' })
  await expect(card(admin, 'New', title)).toHaveCount(0)
  const c = card(admin, 'Won', title)
  await expect(c).toHaveCount(1)
  await expect(c.locator('.chip.gold')).toHaveText(/^Won /)
  await expect(c.getByRole('link', { name: `SD-26-016 ${title}` })).toHaveAttribute('href', '/projects/SD-26-016')

  // A Won Enquiry's panel has no move, edit or close controls.
  await admin.goto(`/enquiries?e=${e.id}`, { waitUntil: 'networkidle' })
  const done = panel(admin, title)
  await expect(done).toBeVisible()
  for (const name of [/^Move to /, /^Mark as /, /^Edit$/]) await expect(done.getByRole('button', { name })).toHaveCount(0)

  // The Client was a Prospect and is Active now: the Clients list shows its status by tab, not in the row.
  const halcyon = main(admin).getByRole('row').filter({ hasText: 'Halcyon Hotels' })
  await admin.goto('/clients?status=active', { waitUntil: 'networkidle' })
  await expect(halcyon).toHaveCount(1)
  await expect(halcyon).toContainText('SD-26-016')
  await admin.goto('/clients?status=prospect', { waitUntil: 'networkidle' })
  await expect(halcyon).toHaveCount(0)
})

test('a Member is sent to the Dashboard', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/enquiries', { waitUntil: 'networkidle' })
  expect(new URL(zoya.url()).pathname).toBe('/dashboard')
})
