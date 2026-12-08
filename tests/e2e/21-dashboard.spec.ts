// The Dashboard (app/dashboard/page.tsx, design/project/Main.dc.html) on the seeded desk: the Admin's counts, Needs
// attention, the Deliverables waiting, the open Enquiries, the overdue tasks; Recent activity for both; and what a
// Member does not get (no Enquiries, no Team workload, no value, only their own tasks under "My tasks").
// The seed moves its sample world so that its "7 Dec 2026" is today: no date, weekday or month is asserted here.
// Changes no shared demo data.
import type { Locator, Page } from '@playwright/test'
import { expect, person, test } from './fixtures'

/** A panel of the Dashboard: a <section aria-labelledby> is a region named by its heading. */
const panel = (page: Page, heading: string) => page.locator('main').getByRole('region', { name: heading, exact: true })
/** The big number on a count tile, by its label. */
const tile = (page: Page, label: string) => page.locator('main .counts .count').filter({ has: page.getByText(label, { exact: true }) }).locator('b')
/** The names a panel links to, sorted (the order is the read's, by how long each has waited). */
const linkNames = async (where: Locator) => (await where.getByRole('link').allTextContents()).map((t) => t.trim()).sort()

test('the Admin sees the counts, what needs attention, the waiting Deliverables, the open Enquiries and the overdue tasks', async ({ as }) => {
  const page = await as(person('admin'))
  await page.goto('/dashboard', { waitUntil: 'networkidle' })
  const main = page.locator('main')
  await expect(main.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'New task', exact: true })).toHaveAttribute('href', '/tasks?new=1')
  await expect(main.getByRole('link', { name: 'New enquiry', exact: true })).toHaveAttribute('href', '/enquiries?new=1')

  // The count tiles.
  await expect(tile(page, 'Active projects')).toHaveText('06')
  await expect(tile(page, 'Delayed')).toHaveText('02')
  await expect(tile(page, 'Blocked')).toHaveText('01')
  await expect(tile(page, 'Deliverables with client')).toHaveText('05')
  await expect(tile(page, 'Open enquiries')).toHaveText('04')
  await expect(tile(page, 'Tasks overdue')).toHaveText('03')
  // Under "Open enquiries": the Clients won in the last 30 days (their first Project was made in them), each named as
  // a link while there are three or fewer. On the seeded desk that is Tessera Tiles alone.
  const won = main.locator('.counts .count').filter({ has: page.getByText('Open enquiries', { exact: true }) })
  await expect(won).toContainText('1 client won in 30 days')
  await expect(won.getByRole('link')).toHaveCount(1)
  await expect(won.getByRole('link', { name: 'Tessera Tiles', exact: true })).toHaveAttribute('href', /^\/clients\/[^/]+$/)

  // Needs attention: the Blocked Campaigns Workstream of SD-26-015, and "Menu system" past its agreed rounds.
  const attn = panel(page, 'Needs attention')
  const blocked = attn.getByRole('row').filter({ hasText: 'SD-26-015' })
  await expect(blocked).toHaveCount(1)
  await expect(blocked.getByRole('link', { name: 'Campaigns', exact: true })).toHaveAttribute('href', '/projects/SD-26-015#ws-campaigns')
  await expect(blocked).toContainText('Workstream · stage Production')
  await expect(blocked).toContainText('Blocked')
  await expect(blocked).toContainText('Waiting for product photographs')
  await expect(blocked).toContainText('Clear what is blocking it')
  const menu = attn.getByRole('row').filter({ hasText: 'Menu system' })
  await expect(menu).toHaveCount(1)
  await expect(menu).toContainText('Out of scope')
  await expect(menu).toContainText('Revision round 3, 2 agreed')
  await expect(menu).toContainText('Agree an extra charge with the client')
  await expect(menu.getByRole('link', { name: 'Menu system', exact: true })).toHaveAttribute('href', /^\/projects\/SD-26-014\?d=[^#]+#ws-branding$/)

  // The Deliverables waiting: five With client, three in Internal review.
  const withClient = panel(page, 'With client')
  await expect(withClient.getByRole('row')).toHaveCount(5)
  expect(await linkNames(withClient)).toEqual(['Campaign key visual', 'Home page design', 'Logo options', 'Packaging concepts', 'Static posts, set 1'])
  const internal = panel(page, 'Internal review')
  await expect(internal.getByRole('row')).toHaveCount(3)
  expect(await linkNames(internal)).toEqual(['Guidelines draft', 'Landing page copy', 'Reel 03 edit'])
  await expect(internal.getByRole('row').filter({ hasText: 'Reel 03 edit' })).toContainText('Rohan Das, for Meera Pillai')

  // The four open Enquiries, each with its value, each opening its panel.
  const enq = panel(page, 'Enquiries')
  await expect(enq.getByRole('row')).toHaveCount(4)
  for (const name of ['Halcyon Hotels', 'Banyan Schools', 'Loom & Leaf', 'Saffron Finance']) {
    await expect(enq.getByRole('link', { name, exact: true })).toHaveAttribute('href', /^\/enquiries\?e=.+/)
  }
  await expect(enq.getByRole('link', { name: 'All 4 open', exact: true })).toHaveAttribute('href', '/enquiries')
  await expect(enq).toContainText('₹')
  await expect(enq).toContainText('Last won: Tessera Tiles')

  // The three overdue tasks, each late, each opening the task panel.
  const due = panel(page, 'Due today and overdue')
  for (const title of ['Fix form validation on the enquiry page', 'Chase product photographs', 'Export logo files for review']) {
    const r = due.getByRole('row').filter({ has: page.getByRole('link', { name: title, exact: true }) })
    await expect(r).toHaveCount(1)
    await expect(r).toContainText('late')
    await expect(r.getByRole('link', { name: title, exact: true })).toHaveAttribute('href', /^\/tasks\?t=.+/)
  }

  // Team workload: the busiest person first, linking to their place on the Team screen.
  const load = panel(page, 'Team workload')
  await expect(load.getByRole('link', { name: 'Ananya Iyer', exact: true })).toHaveAttribute('href', /^\/team\?p=.+/)
  await expect(load.getByRole('link', { name: 'Team', exact: true })).toHaveAttribute('href', '/team')
  await expect(panel(page, 'Milestones, next 14 days').getByRole('link', { name: 'Website launch', exact: true })).toHaveAttribute('href', '/projects/SD-26-009#ws-website')
})

/** Recent activity, with the seeded Stage move in it, worded with who, what, the change and where. */
async function recentWithTheStageMove(page: Page): Promise<Locator> {
  await page.goto('/dashboard', { waitUntil: 'networkidle' })
  const recent = panel(page, 'Recent activity')
  const moved = recent.getByRole('row').filter({ hasText: 'Meera Pillai moved the Stage' })
  await expect(moved).toHaveCount(1)
  await expect(moved).toContainText('Wireframes → Design')
  await expect(moved).toContainText('Aranya Living · Brand and launch')
  return recent
}

test("the Admin's Recent activity names who moved what, with the change, and leaves out sign-ins and people rows", async ({ as }) => {
  // Every browser test before this one signed someone in, and the Settings spec added people. None of that is the
  // work, so the seeded Stage move is still among the six newest rows.
  const recent = await recentWithTheStageMove(await as(person('admin')))
  await expect(recent).not.toContainText(/signed in|sign-in failed|added a person|changed a level/i)
})

test("a Manager's Recent activity names who moved what, with the change", async ({ as }) => {
  await recentWithTheStageMove(await as(person('manager', 'Meera')))
})

test('a Member sees no Enquiries, no Team workload, no value, and only their own tasks under "My tasks"', async ({ as }) => {
  const page = await as(person('member', 'Zoya'))
  await page.goto('/dashboard', { waitUntil: 'networkidle' })
  const main = page.locator('main')
  await expect(main.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await expect(main.getByRole('heading', { name: 'Enquiries', exact: true })).toHaveCount(0)
  await expect(main.getByRole('heading', { name: 'Team workload', exact: true })).toHaveCount(0)
  await expect(main.getByRole('heading', { name: 'Due today and overdue', exact: true })).toHaveCount(0)
  await expect(main.getByRole('link', { name: 'New enquiry', exact: true })).toHaveCount(0)
  await expect(main.locator('.counts .count').filter({ hasText: 'Open enquiries' })).toHaveCount(0)
  await expect(main).not.toContainText('₹')

  const mine = panel(page, 'My tasks')
  await expect(main.getByRole('heading', { name: 'My tasks', exact: true })).toBeVisible()
  await expect(mine.locator('tbody').getByRole('row')).toHaveCount(2)
  expect(await linkNames(mine.locator('tbody'))).toEqual(['Icon set for the website', 'Illustrations for the brand pattern'])
})
