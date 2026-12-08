// Screens that show what the desk already holds (Wave 14, lane S).
//   S1  The Dashboard's count tiles also say how many Active Projects have not started, how many were Completed in the
//       last 30 days and (Admin and Manager only) how many Clients were won in the last 30 days, named while there are
//       three or fewer.
//   S2  "Edit project" sets a Project's priority; a priority other than Normal is a chip in the Projects list and in
//       the Project's header.
//   S4  A Contact's organisation is typed in the Contact dialog and shown on the Contact.
//   S5  The Client page shows what "Edit client" holds (website, legal name, GSTIN, billing address, how they found
//       us, About); the website is a link only when it is an http or https address.
// Steps run in order. The numbers in S1 are worked out from the database with the Dashboard's own definitions, so the
// test holds whether or not the specs that add Projects ran first.
// Changes shared demo data and puts it back: SD-26-012's priority is set to Urgent, then Low, then Normal again (no
// activity row). Adds the Client "Quillon Studio" (no Project) with one Contact (Wren Okafor, of Atelier Nine), and
// leaves it archived.
import type { Page } from '@playwright/test'
import { expect, person, row, rows, test, until, write } from './fixtures'

test.describe.configure({ mode: 'serial' })

const main = (page: Page) => page.locator('main')
/** A count tile by its label. */
const tile = (page: Page, label: string) => main(page).locator('.counts .count').filter({ has: page.getByText(label, { exact: true }) })
/** Today in India, as the desk writes a day. */
const indiaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
const minusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)

const CODE = 'SD-26-012'
const CLIENT = 'Quillon Studio'
const CONTACT = 'Wren Okafor'

test('S1: the Dashboard says how many Projects have not started, how many were completed lately, and how many Clients were won', async ({ as }) => {
  const on = indiaToday()
  const since = minusDays(on, 30)
  const upcoming = (await row<{ n: number }>(
    "SELECT count(*) AS n FROM projects WHERE archived_at IS NULL AND status = 'active' AND start_on > ?", on,
  ))!.n
  const completed = (await row<{ n: number }>(
    "SELECT count(*) AS n FROM projects WHERE archived_at IS NULL AND status = 'completed' AND status_changed_on >= ? AND status_changed_on <= ?", since, on,
  ))!.n
  const fresh = await rows<{ name: string }>(
    `SELECT c.name FROM clients c JOIN projects p ON p.client_id = c.id AND p.archived_at IS NULL
      WHERE c.archived_at IS NULL GROUP BY c.id, c.name HAVING MIN(p.created_at) >= ? ORDER BY c.name`, since,
  )
  // The demo desk: Tessera Tiles' first Project (SD-26-015) was made this month.
  expect(fresh.map((c) => c.name)).toContain('Tessera Tiles')

  const page = await as(person('admin'))
  await page.goto('/dashboard', { waitUntil: 'networkidle' })
  const active = tile(page, 'Active projects')
  await expect(active).toContainText(`${upcoming} not started yet`)
  await expect(active).toContainText(`${completed} completed in 30 days`)
  const enquiries = tile(page, 'Open enquiries')
  await expect(enquiries).toContainText(`${fresh.length} ${fresh.length === 1 ? 'client' : 'clients'} won in 30 days`)
  // Each is named as a link while there are three or fewer; the specs that win Enquiries before this one make more,
  // and then the tile has the count alone (21-dashboard reads the names on the seeded desk).
  if (fresh.length <= 3) {
    await expect(enquiries.getByRole('link')).toHaveCount(fresh.length)
    for (const c of fresh) await expect(enquiries.getByRole('link', { name: c.name, exact: true })).toHaveAttribute('href', /^\/clients\/.+/)
  } else await expect(enquiries.getByRole('link')).toHaveCount(0)

  // A Member sees the Projects line for their own Projects, and nothing about Clients.
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/dashboard', { waitUntil: 'networkidle' })
  await expect(tile(zoya, 'Active projects')).toContainText('not started yet')
  await expect(main(zoya)).not.toContainText('won in 30 days')
  await expect(main(zoya).getByRole('link', { name: 'Tessera Tiles', exact: true })).toHaveCount(0)
})

test('S2: "Edit project" sets the priority, and a priority other than Normal is a chip in the list and the header', async ({ as }) => {
  const page = await as(person('manager', 'Meera'))
  const priority = async () => (await row<{ priority: string }>('SELECT priority FROM projects WHERE code = ?', CODE))!.priority
  expect(await priority()).toBe('normal')
  const header = () => main(page).locator('.eyebrow').first()
  const listRow = () => main(page).getByRole('row').filter({ hasText: CODE })
  const setTo = async (label: string, value: string) => {
    await main(page).getByRole('button', { name: 'Edit project', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Edit project' })
    await expect(dialog.getByLabel('Priority', { exact: true })).toHaveValue(await priority())
    await dialog.getByLabel('Priority', { exact: true }).selectOption({ label })
    await dialog.getByRole('button', { name: 'Save project', exact: true }).click()
    await expect(dialog).toBeHidden()
    await until(priority, (p) => p === value, `${CODE} to be ${value}`)
  }
  try {
    await page.goto(`/projects/${CODE}`, { waitUntil: 'networkidle' })
    await expect(header().locator('.chip')).toHaveCount(0)
    await setTo('Urgent', 'urgent')
    await expect(header().locator('.chip')).toHaveText('Urgent')

    await page.goto('/projects', { waitUntil: 'networkidle' })
    await expect(listRow()).toContainText('Urgent')

    await page.goto(`/projects/${CODE}`, { waitUntil: 'networkidle' })
    await setTo('Low', 'low')
    await expect(header().locator('.chip')).toHaveText('Low priority')
    await page.goto('/projects', { waitUntil: 'networkidle' })
    await expect(listRow()).toContainText('Low priority')

    await page.goto(`/projects/${CODE}`, { waitUntil: 'networkidle' })
    await setTo('Normal', 'normal')
    await expect(header().locator('.chip')).toHaveCount(0)
    await page.goto('/projects', { waitUntil: 'networkidle' })
    await expect(listRow()).not.toContainText('priority')
    await expect(listRow()).not.toContainText('Urgent')
  } finally {
    // Tidy up if a step above failed part-way: the demo Project goes back to Normal (no screen is needed for that).
    await write("UPDATE projects SET priority = 'normal' WHERE code = ?", CODE)
  }
})

test('S5: the Client page shows what "Edit client" holds, the website as a link only when it is a web address', async ({ as }) => {
  const page = await as(person('manager', 'Meera'))
  await page.goto('/clients', { waitUntil: 'networkidle' })
  await main(page).getByRole('button', { name: 'New client', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New client' })
  await dialog.getByLabel('Name', { exact: true }).fill(CLIENT)
  await dialog.getByLabel('Website', { exact: true }).fill('https://quillon.example/studio')
  await dialog.getByLabel('Legal name', { exact: true }).fill('Quillon Studio Private Limited')
  await dialog.getByLabel('GSTIN', { exact: true }).fill('29ABCDE1234F1Z5')
  await dialog.getByLabel('How they found us', { exact: true }).fill('Saw the Aranya Living launch')
  await dialog.getByLabel('Billing address', { exact: true }).fill('12 Lavelle Road\nBengaluru 560001')
  await dialog.getByLabel('About', { exact: true }).fill('A furniture studio that makes to order.')
  await dialog.getByRole('button', { name: 'Add client', exact: true }).click()
  await page.waitForURL((u) => /^\/clients\/[^/]+$/.test(u.pathname))
  await page.waitForLoadState('networkidle')

  const about = main(page).getByRole('region', { name: 'Details', exact: true })
  await expect(about.getByRole('link', { name: 'quillon.example/studio', exact: true })).toHaveAttribute('href', 'https://quillon.example/studio')
  await expect(about).toContainText('Quillon Studio Private Limited')
  await expect(about).toContainText('29ABCDE1234F1Z5')
  await expect(about).toContainText('12 Lavelle Road')
  await expect(about).toContainText('Bengaluru 560001')
  await expect(about).toContainText('Saw the Aranya Living launch')
  await expect(about).toContainText('A furniture studio that makes to order.')

  // A website that is not an http or https address is shown as plain words, never as a link.
  await main(page).getByRole('button', { name: 'Edit client', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Edit client' })
  await edit.getByLabel('Website', { exact: true }).fill('javascript:alert(1)')
  await edit.getByLabel('GSTIN', { exact: true }).fill('')
  await edit.getByRole('button', { name: 'Save client', exact: true }).click()
  await expect(edit).toBeHidden()
  await expect(about).toContainText('javascript:alert(1)')
  await expect(about.getByRole('link')).toHaveCount(0)
  // A field left empty is not shown at all.
  await expect(about).not.toContainText('GSTIN')
})

test("S4: a Contact's organisation is typed in the Contact dialog and shown on the Contact", async ({ as }) => {
  const page = await as(person('manager', 'Meera'))
  const id = (await row<{ id: string }>('SELECT id FROM clients WHERE name = ?', CLIENT))!.id
  await page.goto(`/clients/${id}`, { waitUntil: 'networkidle' })
  await main(page).getByRole('button', { name: 'Add contact', exact: true }).click()
  const add = page.getByRole('dialog', { name: 'Add contact' })
  await add.getByLabel('Name', { exact: true }).fill(CONTACT)
  await add.getByLabel('Title', { exact: true }).fill('Architect')
  await add.getByLabel('Organisation', { exact: true }).fill('Atelier Nine')
  await add.getByRole('button', { name: 'Add the contact', exact: true }).click()
  await expect(add).toBeHidden()
  const card = main(page).getByRole('article', { name: CONTACT })
  await expect(card).toContainText('Architect')
  await expect(card).toContainText('Atelier Nine')
  expect((await row<{ organisation: string | null }>('SELECT organisation FROM contacts WHERE name = ? AND client_id = ?', CONTACT, id))!.organisation).toBe('Atelier Nine')

  // Changed in "Edit contact".
  await card.getByRole('button', { name: 'Edit contact', exact: true }).click()
  const edit = page.getByRole('dialog', { name: `Edit ${CONTACT}` })
  await expect(edit.getByLabel('Organisation', { exact: true })).toHaveValue('Atelier Nine')
  await edit.getByLabel('Organisation', { exact: true }).fill('Atelier Ten')
  await edit.getByRole('button', { name: 'Save contact', exact: true }).click()
  await expect(edit).toBeHidden()
  await expect(card).toContainText('Atelier Ten')

  // The Client has no Project: it is archived, so the Clients list is as the other specs left it.
  await main(page).getByRole('button', { name: 'Archive client', exact: true }).click()
  await until(async () => (await row<{ archived_at: string | null }>('SELECT archived_at FROM clients WHERE id = ?', id))!.archived_at, (v) => v !== null, 'the Client to be archived')
})
