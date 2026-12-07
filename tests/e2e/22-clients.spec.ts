// The Clients list and a Client's page (app/clients): the seeded Clients by name in their Client status groups, the
// tabs, the Manager and search filters; a Client's page with its Projects, Enquiries (Lost ones kept) and the refusal to
// archive a Client with work under way; "New client", the duplicate-name refusal, a Contact, a note, archive and
// "Show archived".
// Changes shared demo data: adds the Client Orchard Lane Bakery (a Prospect) with one Contact (Asha Kulkarni, primary)
// and one note, and leaves it archived. No seeded Client or Project is changed. Steps run in order.
import type { Page } from '@playwright/test'
import { expect, person, row, test, until } from './fixtures'

test.describe.configure({ mode: 'serial' })

const NEW_CLIENT = 'Orchard Lane Bakery'
const SEEDED = [
  'Northlight Clinics', 'Aranya Living', 'Meridian Cowork', 'Indus Freight', 'Kokum Kitchens', 'Tessera Tiles', 'Lumen Opticals',
  'Halcyon Hotels', 'Banyan Schools', 'Loom & Leaf', 'Saffron Finance', 'Vayu Air Purifiers', 'Cinder Coffee',
]
const PROSPECTS = ['Halcyon Hotels', 'Banyan Schools', 'Loom & Leaf', 'Saffron Finance']

const main = (page: Page) => page.locator('main')
const clientLink = (page: Page, name: string) => main(page).getByRole('link', { name, exact: true })
/** For filter({ has }): a locator inside a row, so it must not start from main. */
const nameLink = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const statusTabs = (page: Page) => main(page).getByRole('navigation', { name: 'Client status' })
const newClientRow = () => row<{ id: string; archived_at: string | null }>('SELECT id, archived_at FROM clients WHERE name = ?', NEW_CLIENT)

test('the list shows every seeded Client, the Prospect tab the four Prospects, and the filters narrow it', async ({ as }) => {
  const page = await as(person('admin'))
  await page.goto('/clients', { waitUntil: 'networkidle' })
  await expect(main(page).getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible()
  for (const name of SEEDED) await expect(clientLink(page, name), name).toBeVisible()
  expect(await main(page).locator('a[href^="/clients/"]').count()).toBeGreaterThanOrEqual(13)
  await expect(statusTabs(page).getByRole('link', { name: /^All · \d+$/ })).toHaveAttribute('aria-current', 'page')
  // Northlight's last change is the Home page design going to the client (the seeded activity row).
  await expect(main(page).getByRole('row').filter({ has: nameLink(page, 'Northlight Clinics') })).toContainText('Home page design')

  await statusTabs(page).getByRole('link', { name: /^Prospect · \d+$/ }).click()
  await page.waitForURL((u) => u.searchParams.get('status') === 'prospect')
  await page.waitForLoadState('networkidle')
  await expect(statusTabs(page).getByRole('link', { name: /^Prospect · \d+$/ })).toHaveAttribute('aria-current', 'page')
  for (const name of PROSPECTS) await expect(clientLink(page, name), name).toBeVisible()
  await expect(clientLink(page, 'Northlight Clinics')).toHaveCount(0)
  await expect(clientLink(page, 'Vayu Air Purifiers')).toHaveCount(0)

  // The Manager picker sends the form at once: Meera Pillai looks after Northlight, Kabir Sethi after Indus Freight.
  await page.goto('/clients', { waitUntil: 'networkidle' })
  await main(page).getByLabel('Manager', { exact: true }).selectOption({ label: 'Meera Pillai' })
  await page.waitForURL((u) => !!u.searchParams.get('manager'))
  await page.waitForLoadState('networkidle')
  await expect(clientLink(page, 'Northlight Clinics')).toBeVisible()
  await expect(clientLink(page, 'Indus Freight')).toHaveCount(0)

  // "Search clients" finds a Client by one of its Contacts.
  await page.goto('/clients', { waitUntil: 'networkidle' })
  await main(page).getByLabel('Search clients', { exact: true }).fill('shalini')
  await main(page).getByLabel('Search clients', { exact: true }).press('Enter')
  await page.waitForURL((u) => u.searchParams.get('q') === 'shalini')
  await page.waitForLoadState('networkidle')
  await expect(clientLink(page, 'Northlight Clinics')).toBeVisible()
  await expect(clientLink(page, 'Aranya Living')).toHaveCount(0)
})

test("a Client's page: the facts, Projects, Enquiries with the Lost one kept, and no archiving while work is under way", async ({ as }) => {
  const page = await as(person('manager', 'Meera'))
  await page.goto('/clients', { waitUntil: 'networkidle' })
  await clientLink(page, 'Northlight Clinics').click()
  await page.waitForURL((u) => /^\/clients\/[^/]+$/.test(u.pathname))
  await page.waitForLoadState('networkidle')
  await expect(main(page).getByRole('heading', { level: 1, name: 'Northlight Clinics' })).toBeVisible()
  const facts = main(page).locator('dl.facts')
  await expect(facts).toContainText('Active')
  await expect(facts).toContainText('Healthcare · Bengaluru')
  await expect(facts).toContainText('Meera Pillai')
  await expect(facts).toContainText('Dr. Shalini Kamath')

  const projects = main(page).getByRole('region', { name: 'Projects' })
  await expect(projects.getByRole('link', { name: /SD-26-009/ })).toBeVisible()
  await expect(projects.getByRole('link', { name: /SD-26-004/ })).toBeVisible()
  const enquiries = main(page).getByRole('region', { name: 'Enquiries' })
  await expect(enquiries.getByRole('link', { name: 'Patient app design', exact: true })).toBeVisible()
  await expect(enquiries.getByRole('row').filter({ hasText: 'Patient app design' })).toContainText('Reason:')
  await expect(enquiries.getByRole('row').filter({ hasText: 'Patient app design' })).toContainText('Lost')
  await expect(enquiries.getByText('Became', { exact: false }).first()).toBeVisible()
  await expect(main(page).getByRole('link', { name: 'New enquiry', exact: true })).toHaveAttribute('href', /^\/enquiries\?new=/)

  await main(page).getByRole('button', { name: 'Archive client', exact: true }).click()
  await expect(main(page).getByRole('alert')).toContainText('Finish or cancel its projects first.')
  expect((await row<{ archived_at: string | null }>('SELECT archived_at FROM clients WHERE name = ?', 'Northlight Clinics'))!.archived_at).toBeNull()
})

test('"New client" adds a Prospect; the same name again is refused', async ({ as }) => {
  const page = await as(person('admin'))
  await page.goto('/clients', { waitUntil: 'networkidle' })
  await main(page).getByRole('button', { name: 'New client', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New client' })
  await expect(dialog).toBeVisible()
  // A dialog opens with the keyboard in its first field (components/ui/Dialog.tsx).
  await expect(dialog.getByLabel('Name', { exact: true })).toBeFocused()
  await dialog.getByLabel('Name', { exact: true }).fill(NEW_CLIENT)
  await dialog.getByLabel('Sector', { exact: true }).fill('Bakery')
  await dialog.getByLabel('City', { exact: true }).fill('Pune')
  await dialog.getByLabel('Manager', { exact: true }).selectOption({ label: 'Kabir Sethi' })
  await dialog.getByRole('button', { name: 'Add client', exact: true }).click()
  await page.waitForURL((u) => /^\/clients\/[^/]+$/.test(u.pathname))
  await page.waitForLoadState('networkidle')
  await expect(main(page).getByRole('heading', { level: 1, name: NEW_CLIENT })).toBeVisible()
  const facts = main(page).locator('dl.facts')
  await expect(facts).toContainText('Prospect')
  await expect(facts).toContainText('Bakery · Pune')
  await expect(facts).toContainText('Kabir Sethi')
  expect((await newClientRow())?.archived_at).toBeNull()

  await page.goto('/clients', { waitUntil: 'networkidle' })
  await expect(clientLink(page, NEW_CLIENT)).toBeVisible()
  await main(page).getByRole('button', { name: 'New client', exact: true }).click()
  const again = page.getByRole('dialog', { name: 'New client' })
  await again.getByLabel('Name', { exact: true }).fill(NEW_CLIENT.toLowerCase())
  await again.getByRole('button', { name: 'Add client', exact: true }).click()
  await expect(again.getByRole('alert')).toContainText('A client with that name already exists.')
  expect((await row<{ n: number }>('SELECT count(*) AS n FROM clients WHERE lower(name) = lower(?)', NEW_CLIENT))!.n).toBe(1)
})

test('a Contact and a note on the new Client, then archiving it moves it to "Show archived"', async ({ as }) => {
  const page = await as(person('admin'))
  const id = (await newClientRow())!.id
  await page.goto(`/clients/${id}`, { waitUntil: 'networkidle' })

  await main(page).getByRole('button', { name: 'Add contact', exact: true }).click()
  const contact = page.getByRole('dialog', { name: 'Add contact' })
  await contact.getByLabel('Name', { exact: true }).fill('Asha Kulkarni')
  await contact.getByLabel('Title', { exact: true }).fill('Owner')
  await contact.getByLabel('Email', { exact: true }).fill('asha@orchardlane.example')
  await expect(contact.getByLabel('Primary Contact', { exact: true })).toBeChecked()
  await contact.getByRole('button', { name: 'Add the contact', exact: true }).click()
  await expect(contact).toBeHidden()
  const card = main(page).getByRole('article', { name: 'Asha Kulkarni' })
  await expect(card).toBeVisible()
  await expect(card).toContainText('Primary')
  await expect(main(page).locator('dl.facts')).toContainText('Asha Kulkarni')
  expect(await row('SELECT title, email, is_primary FROM contacts WHERE client_id = ? AND name = ?', id, 'Asha Kulkarni')).toEqual({
    title: 'Owner', email: 'asha@orchardlane.example', is_primary: 1,
  })

  const body = 'Asked for a quote on festive gift boxes.'
  await main(page).getByRole('button', { name: 'Add note', exact: true }).click()
  const note = page.getByRole('dialog', { name: 'Add note' })
  await note.getByLabel('Kind', { exact: true }).selectOption('call')
  await note.getByLabel('Note', { exact: true }).fill(body)
  await note.getByRole('button', { name: 'Save note', exact: true }).click()
  await expect(note).toBeHidden()
  await expect(main(page).getByRole('region', { name: 'Notes' })).toContainText(body)
  expect(await row('SELECT kind, body FROM client_notes WHERE client_id = ?', id)).toEqual({ kind: 'call', body })

  await main(page).getByRole('button', { name: 'Archive client', exact: true }).click()
  await until(async () => (await newClientRow())?.archived_at ?? null, (v) => v !== null, 'the new Client to be archived')
  await expect(main(page).getByRole('button', { name: 'Restore client', exact: true })).toBeVisible()

  await page.goto('/clients', { waitUntil: 'networkidle' })
  await expect(clientLink(page, 'Northlight Clinics')).toBeVisible()
  await expect(clientLink(page, NEW_CLIENT)).toHaveCount(0)
  await main(page).getByRole('link', { name: 'Show archived', exact: true }).click()
  await page.waitForURL((u) => u.searchParams.get('archived') === '1')
  await page.waitForLoadState('networkidle')
  await expect(clientLink(page, NEW_CLIENT)).toBeVisible()
  await expect(main(page).getByRole('row').filter({ has: nameLink(page, NEW_CLIENT) }).getByRole('button', { name: 'Restore client', exact: true })).toBeVisible()
  await expect(clientLink(page, 'Northlight Clinics')).toHaveCount(0)
})
