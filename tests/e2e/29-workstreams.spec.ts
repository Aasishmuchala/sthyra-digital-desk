// The Workstream sections of a Project page, on SD-26-011 (Aranya Living, Brand and launch) and SD-26-015 (Tessera
// Tiles, its Campaigns Workstream Blocked). Meera (Manager) moves Website to the next Stage, is refused Blocked with no
// reason, takes "Logo options" round the Revision rounds to Out of scope and back, pauses and resumes the Social Media
// Retainer; Ishaan (Admin) clears and sets Blocked on SD-26-015 and adds, edits, archives and restores a Deliverable
// there; Zoya (Member) sees every section, none of the managers' controls, moves only what she works on, and adds and
// archives her own link.
// Leaves the desk changed: SD-26-011's Website is at Development; "Logo options" is With client again with its rounds
// used back at 1 (history rows and activity rows stay); SD-26-015's Campaigns is Blocked again with the seeded reason
// (a new blocked_at); SD-26-015 has one more Deliverable, "Launch teaser cut" (due 20 Dec 2026, live). The Social Media
// Retainer is running, "Brand guidelines" is In progress and Zoya's task is not linked to it, as seeded.
import type { Page } from '@playwright/test'
import { expect, person, row, test, until, write } from './fixtures'

test.describe.configure({ mode: 'serial' })

const BLOCKED = 'Waiting for product photographs from the client'

const main = (page: Page) => page.locator('main')
const section = (page: Page, category: string) => main(page).locator(`#ws-${category}`)
// By Project and name: a Project made from a Template by an earlier spec (23 wins an Enquiry) has Deliverables of the
// same names ("Logo options", "Brand guidelines").
const deliverable = (code: string, name: string) =>
  row<{ id: string; state: string; rounds_used: number; due_on: string | null; archived_at: string | null }>(
    `SELECT d.id, d.state, d.rounds_used, d.due_on, d.archived_at
       FROM deliverables d JOIN workstreams w ON w.id = d.workstream_id JOIN projects p ON p.id = w.project_id
      WHERE p.code = ? AND d.name = ?`,
    code,
    name,
  )

/** Opens a Deliverable's state control and moves it. */
async function move(page: Page, name: string, from: string, to: string) {
  await main(page).getByRole('button', { name: `Deliverable state of ${name}: ${from}. Change` }).click()
  const dialog = page.getByRole('dialog', { name: `Move ${name}` })
  await dialog.getByRole('button', { name: to, exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('Meera moves Website to the next Stage; the strip and the activity show it', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/projects/SD-26-011', { waitUntil: 'networkidle' })
  const web = section(meera, 'website')
  await expect(web.getByRole('list', { name: 'Website stages' }).locator('[aria-current="step"]')).toContainText('Design')
  await web.getByRole('button', { name: 'Move to next stage' }).click()
  await expect(web.getByRole('list', { name: 'Website stages' }).locator('[aria-current="step"]')).toContainText('Development')
  await expect(main(meera).getByRole('region', { name: 'Recent activity' })).toContainText('Design → Development')
  await until(
    () => row<{ name: string }>("SELECT s.name FROM workstreams w JOIN projects p ON p.id = w.project_id JOIN workstream_stages s ON s.id = w.stage_id WHERE p.code = 'SD-26-011' AND w.category = 'website'"),
    (r) => r?.name === 'Development',
    'Website at Development',
  )
})

test('"Mark as Blocked…" with an empty reason is refused', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/projects/SD-26-011', { waitUntil: 'networkidle' })
  await section(meera, 'website').getByRole('button', { name: 'Mark as Blocked…' }).click()
  const dialog = meera.getByRole('dialog', { name: 'Mark Website as Blocked' })
  await dialog.getByRole('button', { name: 'Mark as Blocked' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Say what it is waiting for.')
  const w = await row<{ blocked_at: string | null }>("SELECT w.blocked_at FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE p.code = 'SD-26-011' AND w.category = 'website'")
  expect(w!.blocked_at).toBeNull()
})

test('SD-26-015 shows Blocked with its reason; clearing it removes the chip, and it can be set again', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/projects/SD-26-015', { waitUntil: 'networkidle' })
  const camp = section(admin, 'campaigns')
  await expect(camp.getByText('Blocked', { exact: true })).toBeVisible()
  await expect(camp).toContainText(BLOCKED)

  await camp.getByRole('button', { name: 'Clear blocked' }).click()
  await expect(camp.getByText('Blocked', { exact: true })).toHaveCount(0)
  await expect(camp).not.toContainText(BLOCKED)

  // Put the seeded state back through the screen.
  await camp.getByRole('button', { name: 'Mark as Blocked…' }).click()
  const dialog = admin.getByRole('dialog', { name: 'Mark Campaigns as Blocked' })
  await dialog.getByLabel('What it is waiting for', { exact: true }).fill(BLOCKED)
  await dialog.getByRole('button', { name: 'Mark as Blocked' }).click()
  await expect(dialog).toBeHidden()
  await expect(camp.getByText('Blocked', { exact: true })).toBeVisible()
  await until(
    () => row<{ blocked_reason: string | null }>("SELECT w.blocked_reason FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE p.code = 'SD-26-015' AND w.category = 'campaigns'"),
    (r) => r?.blocked_reason === BLOCKED,
    'Campaigns Blocked again',
  )
})

test('"Logo options" uses its Revision rounds, then reads Out of scope; its history lists the moves', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/projects/SD-26-011', { waitUntil: 'networkidle' })
  const logo = section(meera, 'branding').getByRole('row').filter({ hasText: 'Logo options' })
  await expect(logo).toContainText('Revision round 1 of 2')

  await move(meera, 'Logo options', 'With client', 'Changes requested')
  await expect(logo).toContainText('Revision round 2 of 2')
  await expect(logo.getByText('Out of scope', { exact: true })).toHaveCount(0)

  await move(meera, 'Logo options', 'Changes requested', 'With client')
  await move(meera, 'Logo options', 'With client', 'Changes requested')
  await expect(logo).toContainText('Revision round 3 of 2')
  await expect(logo.getByText('Out of scope', { exact: true })).toBeVisible()
  await until(() => deliverable('SD-26-011', 'Logo options'), (d) => d?.state === 'changes_requested' && d.rounds_used === 3, 'three rounds used')

  // The history, from its name.
  await logo.getByRole('link', { name: 'Logo options' }).click()
  await meera.waitForURL((u) => u.searchParams.has('d'))
  const history = main(meera).getByRole('table', { name: 'History of Logo options' })
  // The seed has earlier moves; the three made here come first.
  await expect(history.getByRole('row').nth(2)).toContainText('from With client to Changes requested')
  await expect(history.getByRole('row').nth(1)).toContainText('from Changes requested to With client')
  await expect(history.getByRole('row').first()).toContainText('Meera Pillai moved it from With client to Changes requested')
  await expect(history.getByRole('row').first()).toContainText('Revision round 3')

  // Back as seeded: With client, one round used (a hand correction through "Edit").
  await move(meera, 'Logo options', 'Changes requested', 'With client')
  await logo.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = meera.getByRole('dialog', { name: 'Edit Logo options' })
  await edit.getByLabel('Revision rounds used', { exact: true }).fill('1')
  await edit.getByRole('button', { name: 'Save deliverable' }).click()
  await expect(edit).toBeHidden()
  await expect(logo).toContainText('Revision round 1 of 2')
  await until(() => deliverable('SD-26-011', 'Logo options'), (d) => d?.state === 'with_client' && d.rounds_used === 1, 'Logo options as seeded')
})

test('"Add workstream" offers neither Branding nor Website on SD-26-011', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/projects/SD-26-011', { waitUntil: 'networkidle' })
  await main(meera).getByRole('button', { name: 'Add workstream' }).click()
  const dialog = meera.getByRole('dialog', { name: 'Add a workstream' })
  const options = await dialog.getByLabel('Category', { exact: true }).locator('option').allTextContents()
  expect(options).toContain('Campaigns')
  for (const taken of ['Branding', 'Website', 'Social Media', 'Branding Strategy']) expect(options).not.toContain(taken)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
})

test('"Pause retainer" on Social Media shows Paused, and "Resume" runs it again', async ({ as }) => {
  const meera = await as(person('manager', 'Meera'))
  await meera.goto('/projects/SD-26-011', { waitUntil: 'networkidle' })
  const social = section(meera, 'social_media')
  const status = () => row<{ retainer_status: string }>("SELECT w.retainer_status FROM workstreams w JOIN projects p ON p.id = w.project_id WHERE p.code = 'SD-26-011' AND w.category = 'social_media'")

  await social.getByRole('button', { name: 'Pause retainer' }).click()
  await expect(social.getByText('Paused', { exact: true })).toBeVisible()
  await until(status, (r) => r?.retainer_status === 'paused', 'the retainer paused')

  await social.getByRole('button', { name: 'Resume' }).click()
  await expect(social.getByText('Paused', { exact: true })).toHaveCount(0)
  await expect(social.getByRole('button', { name: 'Pause retainer' })).toBeVisible()
  await until(status, (r) => r?.retainer_status === 'running', 'the retainer running')
})

test('Ishaan adds a Deliverable to SD-26-015, changes its date, archives it and restores it', async ({ as }) => {
  const admin = await as(person('admin'))
  await admin.goto('/projects/SD-26-015', { waitUntil: 'networkidle' })
  const camp = section(admin, 'campaigns')

  await camp.getByRole('button', { name: 'Add deliverable' }).click()
  const add = admin.getByRole('dialog', { name: 'Add a deliverable to Campaigns' })
  await add.getByLabel('Deliverable', { exact: true }).fill('Launch teaser cut')
  await add.getByLabel('Owner', { exact: true }).selectOption({ label: 'Rohan Das' })
  await add.getByLabel('Due date', { exact: true }).fill('2026-12-18')
  await add.getByRole('button', { name: 'Add deliverable' }).click()
  await expect(add).toBeHidden()
  const teaser = camp.getByRole('row').filter({ hasText: 'Launch teaser cut' })
  await expect(teaser).toContainText('Rohan Das')
  await until(() => deliverable('SD-26-015', 'Launch teaser cut'), (d) => d?.due_on === '2026-12-18', 'the new Deliverable')

  await teaser.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = admin.getByRole('dialog', { name: 'Edit Launch teaser cut' })
  await edit.getByLabel('Due date', { exact: true }).fill('2026-12-20')
  await edit.getByRole('button', { name: 'Save deliverable' }).click()
  await expect(edit).toBeHidden()
  await expect(teaser).toContainText('20 Dec')
  await until(() => deliverable('SD-26-015', 'Launch teaser cut'), (d) => d?.due_on === '2026-12-20', 'the new date')

  await teaser.getByRole('button', { name: 'Edit', exact: true }).click()
  await admin.getByRole('dialog', { name: 'Edit Launch teaser cut' }).getByRole('button', { name: 'Archive deliverable' }).click()
  await expect(teaser).toHaveCount(0)
  await until(() => deliverable('SD-26-015', 'Launch teaser cut'), (d) => !!d?.archived_at, 'the Deliverable archived')

  await main(admin).getByRole('link', { name: 'Show archived' }).click()
  await admin.waitForURL((u) => u.searchParams.get('archived') === '1')
  await expect(teaser.getByText('Archived', { exact: true })).toBeVisible()
  await teaser.getByRole('button', { name: 'Restore Launch teaser cut' }).click()
  await expect(teaser.getByText('Archived', { exact: true })).toHaveCount(0)
  await until(() => deliverable('SD-26-015', 'Launch teaser cut'), (d) => d !== undefined && d.archived_at === null, 'the Deliverable restored')
  await expect(main(admin).getByRole('link', { name: 'Hide archived' })).toBeVisible()
})

test('Zoya sees every section and none of the managers’ controls', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/projects/SD-26-011', { waitUntil: 'networkidle' })
  for (const c of ['branding_strategy', 'branding', 'website', 'social_media']) await expect(section(zoya, c), c).toBeVisible()
  for (const name of [
    'Move to next stage', 'Finish workstream', 'Mark as Blocked…', 'Clear blocked', 'Add milestone', 'Mark done', 'Add workstream',
    'Add deliverable', 'Edit', 'Edit stages', 'Edit workstream', 'Pause retainer', 'Resume', 'End retainer', 'Create it now',
  ]) {
    await expect(main(zoya).getByRole('button', { name, exact: true }), name).toHaveCount(0)
  }
  await expect(main(zoya).getByRole('link', { name: 'Show archived' })).toHaveCount(0)
  // Nobody's Deliverable that waits on the client is hers to move.
  await expect(main(zoya).getByRole('button', { name: /^Deliverable state of Logo options/ })).toHaveCount(0)
  expect(await main(zoya).innerText()).not.toContain('₹')
})

test('Zoya moves "Brand guidelines" only once she works on it, and only as far as Internal review', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/projects/SD-26-011', { waitUntil: 'networkidle' })
  const control = main(zoya).getByRole('button', { name: 'Deliverable state of Brand guidelines: In progress. Change' })
  await expect(control).toHaveCount(0)

  // Her pattern illustrations feed the guidelines. The task panel's Deliverable field is another screen's, so the link
  // is made here behind the screen and undone at the end.
  const guidelines = (await deliverable('SD-26-011', 'Brand guidelines'))!
  const task = (await row<{ id: string }>("SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = 'SD-26-011' AND t.title = 'Illustrations for the brand pattern'"))!
  await write('UPDATE tasks SET deliverable_id = ? WHERE id = ?', guidelines.id, task.id)
  try {
    await zoya.reload({ waitUntil: 'networkidle' })
    await control.click()
    const dialog = zoya.getByRole('dialog', { name: 'Move Brand guidelines' })
    await expect(dialog.getByRole('button', { name: 'Internal review', exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'With client', exact: true })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Approved', exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Internal review', exact: true }).click()
    await expect(dialog).toBeHidden()
    await until(() => deliverable('SD-26-011', 'Brand guidelines'), (d) => d?.state === 'internal_review', 'Brand guidelines in Internal review')

    // Meera puts it back to In progress, as seeded.
    const meera = await as(person('manager', 'Meera'))
    await meera.goto('/projects/SD-26-011', { waitUntil: 'networkidle' })
    await move(meera, 'Brand guidelines', 'Internal review', 'In progress')
    await until(() => deliverable('SD-26-011', 'Brand guidelines'), (d) => d?.state === 'in_progress', 'Brand guidelines back In progress')
  } finally {
    await write('UPDATE tasks SET deliverable_id = NULL WHERE id = ?', task.id)
  }
})

test('Zoya adds a working-file link and archives it', async ({ as }) => {
  const zoya = await as(person('member', 'Zoya'))
  await zoya.goto('/projects/SD-26-011', { waitUntil: 'networkidle' })
  const files = main(zoya).getByRole('region', { name: 'Working files' })
  await files.getByRole('button', { name: 'Add link' }).click()
  const dialog = zoya.getByRole('dialog', { name: 'Add a working-file link' })
  await dialog.getByLabel('Label', { exact: true }).fill('Pattern sketches')
  await dialog.getByLabel('Workstream', { exact: true }).selectOption({ label: 'Branding' })
  await dialog.getByLabel('Address', { exact: true }).fill('https://www.figma.com/file/zoya-pattern-sketches')
  await dialog.getByRole('button', { name: 'Add link' }).click()
  await expect(dialog).toBeHidden()
  await expect(files.getByRole('link', { name: 'Pattern sketches' })).toBeVisible()
  await expect(files).toContainText('Figma · Branding')
  // Someone else's link is not hers to archive.
  await expect(files.getByRole('button', { name: 'Archive link Aranya identity' })).toHaveCount(0)

  await files.getByRole('button', { name: 'Archive link Pattern sketches' }).click()
  await expect(files.getByRole('link', { name: 'Pattern sketches' })).toHaveCount(0)
  await until(() => row<{ archived_at: string | null }>("SELECT archived_at FROM links WHERE label = 'Pattern sketches'"), (l) => !!l?.archived_at, 'the link archived')
})
