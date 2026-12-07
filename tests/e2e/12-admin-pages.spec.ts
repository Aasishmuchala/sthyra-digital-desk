// The Admin's pages: /settings, /settings/activity (who did what) and /settings/outbox (emails the desk keeps). All
// three are for the Admin only: a Manager and a Member are sent to the Dashboard. Reads what earlier specs did
// (01 signed people in, 09 asked for a reset link for Omar Siddiqui) and adds one person, Kiran Shah, so the newest
// rows are known.
import { addPerson, expect, person, row, test, userId } from './fixtures'

const KIRAN = { name: 'Kiran Shah', email: 'kiran.shah@studio-test.example' }
const ADMIN_PAGES = ['/settings', '/settings/activity', '/settings/outbox']

test('the activity page lists added people, sign-ins, and one project\'s or one person\'s record', async ({ as }) => {
  const admin = await as(person('admin'))
  await addPerson(admin, { name: KIRAN.name, email: KIRAN.email, level: 'manager', departments: ['Development'] })

  await admin.goto('/settings', { waitUntil: 'networkidle' })
  await admin.getByRole('link', { name: 'Activity', exact: true }).click()
  await admin.waitForURL((u) => u.pathname === '/settings/activity')
  await expect(admin.getByRole('heading', { name: 'Who did what' })).toBeVisible()
  const lines = admin.locator('main table tbody tr')
  await expect(lines.filter({ hasText: 'Signed in' }).first()).toBeVisible()

  // The Admin's own record, newest first: the person just added, with their name, address and Level.
  await admin.getByLabel('Person').selectOption({ label: 'Ishaan Rao · Admin' })
  await admin.getByRole('button', { name: 'Show', exact: true }).click()
  await admin.waitForURL(/person=/)
  await expect(lines.first()).toContainText('Added a person')
  await expect(lines.first()).toContainText(`${KIRAN.name} (${KIRAN.email}), Manager`)
  await expect(lines.first()).toContainText('Ishaan Rao')
  for (const who of await lines.locator('td:nth-child(2)').allInnerTexts()) expect(who).toContain('Ishaan Rao')

  // One project's record: the seeded Stage move and Deliverable changes on SD-26-011, and nothing from elsewhere.
  await admin.goto('/settings/activity', { waitUntil: 'networkidle' })
  await admin.getByLabel('Project', { exact: true }).selectOption({ label: 'SD-26-011 · Brand and launch' })
  await admin.getByRole('button', { name: 'Show', exact: true }).click()
  await admin.waitForURL(/project=/)
  const move = lines.filter({ hasText: 'Moved the Stage' }).filter({ hasText: 'Wireframes → Design' })
  await expect(move).toContainText('Meera Pillai')
  await expect(move).toContainText('Website')
  await expect(lines.filter({ hasText: 'Moved a deliverable' }).filter({ hasText: 'Brand strategy deck' })).toContainText('With client → Approved')
  for (const t of await lines.locator('td:nth-child(4)').allInnerTexts()) expect(t).toContain('SD-26-011')

  // One person's record: Meera's sign-ins (01-access signed her in).
  await admin.goto(`/settings/activity?person=${await userId('Meera Pillai')}`, { waitUntil: 'networkidle' })
  await expect(lines.filter({ hasText: 'Signed in' }).first()).toBeVisible()
  for (const who of await lines.locator('td:nth-child(2)').allInnerTexts()) expect(who).toContain('Meera Pillai')
})

test('the outbox lists held emails, with reset links hidden', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/settings', { waitUntil: 'networkidle' })
  await admin.getByRole('link', { name: 'Emails', exact: true }).click()
  await admin.waitForURL((u) => u.pathname === '/settings/outbox')
  await expect(admin.getByRole('heading', { name: 'Emails from the desk' })).toBeVisible()
  await expect(admin.locator('main')).toContainText('Email is not set up, so nothing is sent')

  const invite = admin.locator('main tbody tr').filter({ hasText: KIRAN.email })
  await expect(invite).toContainText('Your login to the Sthyra Digital desk')
  await expect(invite).toContainText('Held')

  // 09-reset asked for a link for Omar; its body shows, but never the link itself.
  expect(await row("SELECT id FROM outbox WHERE to_email = 'omar.siddiqui@studio-test.example' AND kind = 'reset'"), '09-reset asked for a link').toBeTruthy()
  const reset = admin.locator('main tbody tr').filter({ hasText: 'omar.siddiqui@studio-test.example' }).filter({ hasText: 'Choose a new password' }).first()
  await expect(reset).toContainText('Held')
  await reset.getByText('Choose a new password for the Sthyra Digital desk').click()
  const body = await reset.locator('pre').innerText()
  expect(body).toContain('/reset/…')
  expect(body).not.toMatch(/\/reset\/[A-Za-z0-9_-]{20,}/)
})

test('the Admin opens all three; a Manager and a Member are sent to the Dashboard', async ({ as }) => {
  const admin = await as(person('admin'))
  for (const path of ADMIN_PAGES) {
    await admin.goto(path, { waitUntil: 'domcontentloaded' })
    expect(new URL(admin.url()).pathname, `the Admin on ${path}`).toBe(path)
    await expect(admin.locator('h1').first()).toBeVisible()
  }
  for (const who of [person('manager', 'Meera'), person('manager', 'Kabir'), person('member', 'Zoya'), person('member', 'Farah')]) {
    const page = await as(who)
    for (const path of ADMIN_PAGES) {
      await page.goto(path, { waitUntil: 'domcontentloaded' })
      expect(new URL(page.url()).pathname, `${who.name} on ${path}`).toBe('/dashboard')
      const text = await page.locator('body').innerText()
      for (const words of ['Who did what', 'Emails from the desk', 'How it looks and who sees what']) expect(text, `${who.name} on ${path}`).not.toContain(words)
    }
  }
})
