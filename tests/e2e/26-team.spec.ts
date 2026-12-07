// The Team screen (app/team/page.tsx): the seeded people with their Level and workload, a pending invite, a
// person's panel under the table (?p=: email and open tasks), the Admin's "Invite person" with its one-time link,
// and the Pending invites panel with "Resend" and "Cancel invite"; a Manager without those; a Member who sees the
// directory without number columns, and only their own numbers and tasks. Nothing on a phone scrolls sideways.
// Changes shared demo data: adds one person (Priya Team-<tag>, a Member), resends her invite and cancels it (her
// access ends switched off). No seeded person is changed.
import type { Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { expect, person, row, rows, test, userId } from './fixtures'

const SEEDED = [
  'Ishaan Rao', 'Meera Pillai', 'Kabir Sethi', 'Ananya Iyer', 'Nikhil Verma', 'Tara Menon', 'Rohan Das', 'Dev Malhotra', 'Farah Khan', 'Zoya Fernandes',
]

const main = (page: Page) => page.locator('main')
const peopleTable = (page: Page) => main(page).getByRole('region', { name: 'People', exact: true })
const invitesPanel = (page: Page) => main(page).getByRole('region', { name: 'Pending invites', exact: true })
/** A person's row in the People table. */
const personRow = (page: Page, name: string) => peopleTable(page).getByRole('row').filter({ hasText: name })
const cell = (page: Page, name: string, col: 'open' | 'week' | 'overdue') => personRow(page, name).locator(`td[data-col="${col}"]`)
const openTasksOf = async (name: string) =>
  rows<{ id: string; title: string }>(
    `SELECT t.id, t.title FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE t.assignee_id = ? AND t.state <> 'done' AND t.archived_at IS NULL AND p.archived_at IS NULL AND p.status IN ('active', 'paused')`,
    await userId(name),
  )

test('the Admin sees the seeded people, their workload, a pending invite and one person\'s open tasks', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/team', { waitUntil: 'networkidle' })
  await expect(main(admin).getByRole('heading', { level: 1, name: 'Team' })).toBeVisible()
  for (const name of SEEDED) await expect(personRow(admin, name), name).toHaveCount(1)
  await expect(personRow(admin, 'Ishaan Rao')).toContainText('Admin')
  await expect(personRow(admin, 'Kabir Sethi')).toContainText('Manages')
  await expect(personRow(admin, 'Zoya Fernandes')).toContainText('SD-26-011')

  // Rohan Das: 6 open, 2 due this week, none overdue (no earlier spec touches his tasks).
  await expect(cell(admin, 'Rohan Das', 'open')).toHaveText('6')
  await expect(cell(admin, 'Rohan Das', 'week')).toHaveText('2')
  await expect(cell(admin, 'Rohan Das', 'overdue')).toHaveText('0')
  await expect(peopleTable(admin).getByRole('row').filter({ hasText: 'Whole team' })).toHaveCount(1)
  await expect(personRow(admin, 'Rohan Das').getByRole('button', { name: 'Edit', exact: true })).toBeVisible()

  // Aditi Bose has an unused invite: she is under Pending invites, not in the People table.
  const aditi = invitesPanel(admin).getByRole('row').filter({ hasText: 'Aditi Bose' })
  await expect(aditi).toContainText('Pending invite')
  await expect(aditi).toContainText('Member')
  await expect(aditi.getByRole('button', { name: 'Resend', exact: true })).toBeVisible()
  await expect(aditi.getByRole('button', { name: 'Cancel invite', exact: true })).toBeVisible()
  await expect(personRow(admin, 'Aditi Bose')).toHaveCount(0)

  // His row opens his open tasks under the table, each a link to its panel on the Tasks screen.
  await personRow(admin, 'Rohan Das').getByRole('link', { name: 'Rohan Das', exact: true }).click()
  await admin.waitForURL((u) => u.pathname === '/team' && u.searchParams.get('p') !== null)
  await admin.waitForLoadState('networkidle')
  const his = main(admin).getByRole('region', { name: 'Open tasks · Rohan Das', exact: true })
  await expect(his).toBeVisible()
  // The email is in his panel, not in the table's row.
  await expect(his.getByRole('link', { name: 'rohan@sthyradigital.example', exact: true })).toBeVisible()
  await expect(personRow(admin, 'Rohan Das')).not.toContainText('@')
  const tasks = await openTasksOf('Rohan Das')
  expect(tasks).toHaveLength(6)
  await expect(his.locator('a[href^="/tasks?t="]')).toHaveCount(6)
  for (const t of tasks) await expect(his.locator(`a[href="/tasks?t=${t.id}"]`), t.title).toHaveText(t.title)
})

test('"Invite person" adds one and shows the link once; "Resend" makes a new one; "Cancel invite" ends it', async ({ as }) => {
  const admin = await as(person('admin'))
  const tag = randomBytes(3).toString('hex')
  const name = `Priya Team-${tag}`
  const email = `priya.team.${tag}@studio-test.example`
  await admin.goto('/team', { waitUntil: 'networkidle' })
  await main(admin).getByRole('button', { name: 'Invite person', exact: true }).click()
  const dialog = admin.getByRole('dialog', { name: 'Invite a person' })
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByLabel('Email', { exact: true }).fill(email)
  await dialog.getByLabel('Work', { exact: true }).fill('Copywriter')
  await dialog.getByLabel('Level', { exact: true }).selectOption('member')
  await dialog.getByRole('group', { name: 'Departments' }).getByLabel('Marketing', { exact: true }).check()
  await dialog.getByRole('button', { name: 'Send invite', exact: true }).click()
  const shown = dialog.getByRole('status')
  await expect(shown).toContainText(`Set-password link for ${name}`)
  await expect(shown).toContainText('/reset/')
  const made = await row<{ id: string; level: string; active: number }>('SELECT id, level, active FROM users WHERE email = ?', email)
  expect(made).toMatchObject({ level: 'member', active: 1 })
  expect((await rows<{ department: string }>('SELECT department FROM user_departments WHERE user_id = ?', made!.id)).map((d) => d.department)).toEqual(['marketing'])
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()

  // She has not signed in, so she is a pending invite; a reload no longer shows her link.
  const hers = invitesPanel(admin).getByRole('row').filter({ hasText: name })
  await expect(hers).toContainText('Pending invite')
  await admin.reload({ waitUntil: 'networkidle' })
  expect(await main(admin).innerText()).not.toContain('/reset/')

  await hers.getByRole('button', { name: 'Resend', exact: true }).click()
  await expect(hers.getByRole('status')).toContainText('/reset/')
  expect((await row<{ n: number }>("SELECT count(*) AS n FROM reset_tokens WHERE user_id = ? AND kind = 'invite'", made!.id))!.n).toBeGreaterThanOrEqual(2)

  await hers.getByRole('button', { name: 'Cancel invite', exact: true }).click()
  const sure = admin.getByRole('dialog', { name: `Cancel the invite for ${name}` })
  await sure.getByRole('button', { name: 'Cancel the invite', exact: true }).click()
  await expect(invitesPanel(admin).getByRole('row').filter({ hasText: name })).toHaveCount(0)
  expect((await row<{ active: number }>('SELECT active FROM users WHERE id = ?', made!.id))!.active).toBe(0)
  expect((await row<{ n: number }>('SELECT count(*) AS n FROM reset_tokens WHERE user_id = ? AND used_at IS NULL', made!.id))!.n).toBe(0)
})

test('a Manager sees every number but none of the Admin\'s controls', async ({ as }) => {
  const kabir = await as(person('manager', 'Kabir'))
  await kabir.goto('/team', { waitUntil: 'networkidle' })
  await expect(main(kabir).getByRole('button', { name: 'Invite person' })).toHaveCount(0)
  await expect(main(kabir).getByRole('button', { name: 'Edit' })).toHaveCount(0)
  // Only the Admin can act on an invite, so only the Admin gets the Pending invites panel.
  await expect(invitesPanel(kabir)).toHaveCount(0)
  await expect(cell(kabir, 'Rohan Das', 'open')).toHaveText('6')
  await expect(cell(kabir, 'Nikhil Verma', 'open')).toHaveText(/^\d+$/)
  await expect(personRow(kabir, 'Nikhil Verma').getByRole('link', { name: 'Nikhil Verma', exact: true })).toHaveAttribute('href', /\/team\?p=/)
})

test('a Member sees the directory and only her own numbers and tasks', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/team', { waitUntil: 'networkidle' })
  for (const name of SEEDED) await expect(personRow(zoya, name), name).toHaveCount(1)
  await expect(personRow(zoya, 'Nikhil Verma')).toContainText('Member')
  await expect(personRow(zoya, 'Nikhil Verma')).not.toContainText('@')
  await expect(invitesPanel(zoya)).toHaveCount(0)
  await expect(main(zoya).getByRole('button', { name: 'Invite person' })).toHaveCount(0)
  await expect(main(zoya).getByRole('button', { name: 'Edit' })).toHaveCount(0)

  // No number columns: her own numbers are under her name; nobody else's, and no team total.
  await expect(peopleTable(zoya).getByRole('columnheader', { name: 'Open tasks' })).toHaveCount(0)
  await expect(peopleTable(zoya).locator('td[data-col]')).toHaveCount(0)
  await expect(personRow(zoya, 'Zoya Fernandes')).toContainText(/\d+ open · \d+ due this week · \d+ overdue/)
  for (const name of SEEDED.filter((n) => n !== 'Zoya Fernandes')) {
    await expect(personRow(zoya, name), name).not.toContainText(' open · ')
    await expect(personRow(zoya, name).getByRole('link', { name, exact: true }), name).toHaveCount(0)
  }
  await expect(peopleTable(zoya).getByRole('row').filter({ hasText: 'Whole team' })).toHaveCount(0)

  // Someone else's tasks stay hidden, even asked for by address.
  const nikhil = await userId('Nikhil Verma')
  await zoya.goto(`/team?p=${nikhil}`, { waitUntil: 'networkidle' })
  await expect(main(zoya).getByRole('region', { name: 'Open tasks · Nikhil Verma' })).toHaveCount(0)
  await expect(main(zoya).locator('a[href^="/tasks?t="]')).toHaveCount(0)
  for (const t of await openTasksOf('Nikhil Verma')) await expect(main(zoya).getByText(t.title, { exact: true }), t.title).toHaveCount(0)

  // Her own row opens her own tasks.
  await personRow(zoya, 'Zoya Fernandes').getByRole('link', { name: 'Zoya Fernandes', exact: true }).click()
  await zoya.waitForURL((u) => u.pathname === '/team' && u.searchParams.get('p') !== null)
  await zoya.waitForLoadState('networkidle')
  const mine = main(zoya).getByRole('region', { name: 'Open tasks · Zoya Fernandes', exact: true })
  for (const title of ['Illustrations for the brand pattern', 'Icon set for the website']) {
    await expect(mine.getByRole('link', { name: title, exact: true }), title).toBeVisible()
  }
})

test('nothing on the Team screen scrolls sideways on a phone', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.setViewportSize({ width: 390, height: 900 })
  await admin.goto(`/team?p=${await userId('Rohan Das')}`, { waitUntil: 'networkidle' })
  const { scroll, view } = await admin.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: window.innerWidth }))
  expect(scroll, 'no sideways scroll at 390 px').toBeLessThanOrEqual(view)
})
