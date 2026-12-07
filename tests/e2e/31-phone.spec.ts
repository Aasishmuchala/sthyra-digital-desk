// The desk on a phone (390 × 844) and a tablet (820 × 1180): every main page, as the Admin, stays inside the screen's
// width (tables may scroll sideways inside their own box; the page itself may not); the bar's links can be reached
// (the current page's link is in view, and the last link of the row can be scrolled to and followed); and on the Tasks
// board a task is moved with the card's own state control.
// Changes shared demo data: Zoya Fernandes's "Icon set for the website" goes to In progress and back to To do at each
// size (four audit rows; it ends as it began).
import type { Page } from '@playwright/test'
import { expect, person, row, test, until } from './fixtures'

test.describe.configure({ mode: 'serial' })

const SIZES = [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
] as const

const ICON = 'Icon set for the website'

/** Every page the spec visits, with the addresses that need a seeded id. */
async function pages(): Promise<string[]> {
  const client = (await row<{ id: string }>('SELECT id FROM clients WHERE name = ?', 'Aranya Living'))!.id
  const enquiry = (await row<{ id: string }>('SELECT id FROM enquiries WHERE title = ?', 'Monthly social media'))!.id
  return [
    '/dashboard', '/clients', `/clients/${client}`, '/enquiries', `/enquiries?e=${enquiry}`, '/projects', '/projects/SD-26-011', '/tasks',
    '/team', '/calendar', '/search?q=Aranya', '/settings/templates/website',
  ]
}

/** How far the page scrolls sideways, and the screen's width. */
const widths = (page: Page) => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: window.innerWidth }))

/** Whether a box lies inside the screen's width. */
async function inView(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.left >= -1 && r.right <= window.innerWidth + 1
  }, selector)
}

for (const size of SIZES) {
  test(`at ${size.width} × ${size.height} no page scrolls sideways, and the bar's links can be reached and followed`, async ({ as }) => {
    test.setTimeout(180_000)
    const admin = await as(person('admin'))
    await admin.setViewportSize(size)
    const nav = admin.getByRole('navigation', { name: 'Main' })
    for (const path of await pages()) {
      await test.step(path, async () => {
        await admin.goto(path, { waitUntil: 'networkidle' })
        await expect(admin.locator('main')).toBeVisible()
        const { scroll, view } = await widths(admin)
        expect(scroll, `${path}: no sideways scroll`).toBeLessThanOrEqual(view + 1)

        // The current page's link (when the page has one in the bar) is brought into view.
        if ((await nav.locator('a[aria-current="page"]').count()) > 0) {
          await expect.poll(() => inView(admin, '.bar .nav a[aria-current="page"]'), { message: `${path}: the current link in view` }).toBe(true)
        }
        // The last link of the row can be scrolled to and followed.
        const last = nav.getByRole('link').last()
        const href = (await last.getAttribute('href'))!
        await last.scrollIntoViewIfNeeded()
        await expect.poll(() => inView(admin, '.bar .nav a:last-of-type'), { message: `${path}: the last link in view` }).toBe(true)
        await last.click()
        await admin.waitForURL((u) => u.pathname === href)
        await admin.waitForLoadState('networkidle')
        expect((await widths(admin)).scroll, `${href}: no sideways scroll`).toBeLessThanOrEqual(size.width + 1)
      })
    }
  })

  test(`at ${size.width} × ${size.height} a task is moved with the card's state control`, async ({ as }) => {
    const zoya = await as(person('member', 'Zoya'))
    await zoya.setViewportSize(size)
    const stateOf = async () => (await row<{ state: string }>("SELECT t.state FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.code = 'SD-26-011' AND t.title = ?", ICON))!.state
    expect(await stateOf()).toBe('todo')
    await zoya.goto('/tasks', { waitUntil: 'networkidle' })
    const board = zoya.locator('main').getByRole('region', { name: 'Board', exact: true })
    const control = board.getByLabel(`State of ${ICON}`, { exact: true })
    await control.scrollIntoViewIfNeeded()
    const box = (await control.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1)
    await control.selectOption('in_progress')
    await until(stateOf, (s) => s === 'in_progress', 'the icon set In progress')
    await expect(board.getByRole('region', { name: 'In progress', exact: true }).getByRole('link', { name: ICON, exact: true })).toBeVisible()
    expect((await widths(zoya)).scroll).toBeLessThanOrEqual(size.width + 1)
    // Back to To do, as the demo starts.
    await board.getByLabel(`State of ${ICON}`, { exact: true }).selectOption('todo')
    await until(stateOf, (s) => s === 'todo', 'the icon set To do again')
    await expect(board.getByRole('region', { name: 'To do', exact: true }).getByRole('link', { name: ICON, exact: true })).toBeVisible()
  })
}
