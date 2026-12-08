// What a browser asks of any site before it shows a page: the desk's icon is served and named in every page's head.
// Changes nothing on the demo desk.
import { expect, test } from './fixtures'

test('the desk has an icon: /icon.svg answers an SVG, and the sign-in page names it', async ({ stranger }) => {
  const page = await stranger()
  const res = await page.request.get('/icon.svg')
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toMatch(/^image\/svg\+xml/)
  expect(await res.text()).toContain('<svg')

  await page.goto('/sign-in', { waitUntil: 'networkidle' })
  const link = page.locator('head link[rel="icon"]')
  await expect(link).toHaveCount(1)
  expect(await link.getAttribute('href')).toMatch(/^\/icon\.svg(\?|$)/)
  expect(await link.getAttribute('type')).toBe('image/svg+xml')
})
