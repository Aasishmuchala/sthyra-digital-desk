// Security headers on pages, the page policy with a fresh nonce on every answer and no policy violations while pages
// run, posts from another site refused, and the health and timed routes (404 without a secret, 200 with it).
// Runs after the other foundation specs: the nightly tidy-up it calls clears used links and old limits, and the
// morning round it calls may add notices. Changes no demo rows of its own.
import type { APIRequestContext, APIResponse, Page } from '@playwright/test'
import { actionId, expect, people, person, row, signIn, test } from './fixtures'
import { BASE, CRON_SECRET, EMPTY_BASE, HOSTED, VERCEL_CRON_SECRET } from './env'

const directive = (csp: string, name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? ''

test('a page carries a nonce-based page policy with no unsafe-inline scripts, and the other security headers', async ({ as }) => {
  const admin = await as(person('admin'))
  const res = await admin.goto('/dashboard', { waitUntil: 'networkidle' })
  const h = res!.headers()
  const csp = h['content-security-policy'] ?? ''
  const scripts = directive(csp, 'script-src')
  const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(scripts)?.[1]
  expect(nonce, `a nonce in script-src: ${scripts}`).toBeTruthy()
  expect(scripts).not.toContain('unsafe-inline')
  expect(scripts).not.toContain('unsafe-eval')
  expect(directive(csp, 'frame-ancestors')).toBe("frame-ancestors 'none'")
  expect(directive(csp, 'object-src')).toBe("object-src 'none'")
  expect(directive(csp, 'form-action')).toBe("form-action 'self'")
  expect(h['x-frame-options']).toBe('DENY')
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(h['strict-transport-security']).toMatch(/^max-age=\d{7,}/)
  expect(h['x-content-type-options']).toBe('nosniff')
  expect(h['x-powered-by']).toBeUndefined()

  // Every script in the page carries this answer's nonce, and the next answer has a new one.
  for (const path of ['/dashboard', '/settings']) {
    const again = await admin.request.get(path)
    const html = await again.text()
    const next = /'nonce-([A-Za-z0-9+/=]+)'/.exec(again.headers()['content-security-policy'] ?? '')?.[1]
    expect(next, path).toBeTruthy()
    expect(next, path).not.toBe(nonce)
    const tags = html.match(/<script\b[^>]*>/g) ?? []
    expect(tags.length, path).toBeGreaterThan(0)
    for (const tag of tags) expect(tag, `a script without the nonce on ${path}`).toContain(`nonce="${next}"`)
  }

  // Signed-out pages carry it too, and so does an API answer's fixed set (without a page policy).
  const signIn = await admin.request.get('/sign-in')
  expect(signIn.headers()['content-security-policy']).toContain("'nonce-")
  expect(signIn.headers()['x-frame-options']).toBe('DENY')
  const health = await admin.request.get('/api/health')
  expect(health.headers()['x-content-type-options']).toBe('nosniff')
  expect(health.headers()['x-frame-options']).toBe('DENY')
})

test('pages run with no page-policy violations', async ({ as, stranger }) => {
  const seen: string[] = []
  const record = async (page: Page) => {
    await page.context().addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        ;(window as unknown as { __csp: string[] }).__csp ??= []
        ;(window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`)
      })
    })
    page.on('console', (m) => {
      if (/Content Security Policy/i.test(m.text())) seen.push(`${new URL(page.url()).pathname}: ${m.text().split('\n')[0]}`)
    })
  }
  const visit = async (page: Page, paths: string[]) => {
    for (const path of paths) {
      await page.goto(path, { waitUntil: 'networkidle' })
      const v = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])
      for (const x of v) seen.push(`${path}: ${x}`)
    }
  }
  const out = await stranger()
  await record(out)
  await visit(out, ['/sign-in', '/reset', '/reset/not-a-real-link-at-all-0000000000'])
  const admin = await as(person('admin'))
  await record(admin)
  await visit(admin, ['/dashboard', '/settings', '/settings/activity', '/settings/outbox', '/account', '/notices', '/design'])
  const meera = await as(person('manager', 'Meera'))
  await record(meera)
  await visit(meera, ['/dashboard', '/account', '/notices'])
  const zoya = await as(person('member', 'Zoya'))
  await record(zoya)
  await visit(zoya, ['/dashboard', '/design'])
  expect(seen).toEqual([])
})

// Every request that changes something must name the desk itself as its Origin (lib/security/headers.ts): the proxy
// refuses the rest. Sent here with a real Admin session, so the only thing wrong is where the request says it came from.
test('a change with no Origin, or from another site, is refused with 403 and changes nothing', async ({ as, playwright }) => {
  test.skip(!!HOSTED, "The hosted desk's server-action ids are known only to its own build, which is not here.")
  const admin = await as(person('admin'))
  const storageState = await admin.context().storageState()
  const email = 'origin.sneak@studio-test.example'
  const addPerson = actionId('app/settings/actions.ts', 'addPerson')
  const setDesignMode = actionId('app/settings/actions.ts', 'setDesignMode')
  const send = (api: APIRequestContext, id: string, args: unknown[]) =>
    api.post('/settings', { headers: { 'Next-Action': id, 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'text/x-component' }, data: JSON.stringify(args) })
  const activityBefore = (await row<{ n: number }>('SELECT count(*) AS n FROM activity'))!.n
  for (const origin of [null, 'https://evil.example', 'null', EMPTY_BASE, 'http://localhost.evil.example']) {
    const what = origin === null ? 'no Origin' : `Origin ${origin}`
    const api = await playwright.request.newContext({ baseURL: BASE, storageState, extraHTTPHeaders: origin === null ? {} : { Origin: origin } })
    try {
      const action = await send(api, addPerson, [{ name: 'Origin Sneak', email, job: '', phone: '', level: 'admin', departments: [] }])
      expect(action.status(), `a server action with ${what}`).toBe(403)
      expect(await action.text(), what).toContain('This request came from another site, so it was refused.')
      // A form posted the plain way, and the sign-in form, are refused the same.
      expect((await api.post('/sign-in', { form: { email: 'x@y.example', password: 'whatever-at-all' } })).status(), `sign-in with ${what}`).toBe(403)
      expect((await api.post('/api/health/flush', { headers: { 'x-desk-cron': CRON_SECRET } })).status(), `a timed route with ${what}`).toBe(403)
      // Reading is not a change: the same session still reads with any Origin.
      expect((await api.get('/settings', { maxRedirects: 0 })).status(), `reading with ${what}`).toBe(200)
    } finally {
      await api.dispose()
    }
  }
  expect(await row('SELECT id FROM users WHERE email = ?', email)).toBeUndefined()
  expect((await row<{ n: number }>('SELECT count(*) AS n FROM activity'))!.n).toBe(activityBefore)
  // From the desk itself the same session's action goes through (one that changes nothing: the mode is already "each").
  const api = await playwright.request.newContext({ baseURL: BASE, storageState, extraHTTPHeaders: { Origin: BASE } })
  try {
    const ok = await send(api, setDesignMode, ['each'])
    expect(ok.status()).toBe(200)
    expect(await ok.text()).not.toContain('You cannot do that.')
  } finally {
    await api.dispose()
  }
})

test('/api/health answers 200 without a session', async ({ playwright }) => {
  const api = await playwright.request.newContext({ baseURL: BASE })
  try {
    const get = await api.get('/api/health')
    expect(get.status()).toBe(200)
    expect(await get.json()).toEqual({ ok: true })
    expect(get.headers()['cache-control']).toBe('no-store')
    expect((await api.head('/api/health')).status()).toBe(200)
  } finally {
    await api.dispose()
  }
})

// Vercel Cron calls the timed routes with a GET carrying `Authorization: Bearer <CRON_SECRET>`; anything else may
// POST with `x-desk-cron: <DESK_CRON_SECRET>` and the desk as its Origin. Without a secret they do not exist.
const bearer = (secret: string) => ({ Authorization: `Bearer ${secret}` })

/** Checks the refusals every timed route shares, then answers the GET (Bearer) and POST (x-desk-cron) that run it. */
async function guarded(api: APIRequestContext, at: string): Promise<[string, APIResponse][]> {
  // GET: refused without the secret, with a wrong one, with the secret but no "Bearer ", with the other secret.
  expect((await api.get(at)).status(), `${at}: GET with no secret`).toBe(404)
  expect((await api.get(at, { headers: bearer(`${VERCEL_CRON_SECRET}x`) })).status(), `${at}: GET with a wrong Bearer secret`).toBe(404)
  expect((await api.get(at, { headers: { Authorization: VERCEL_CRON_SECRET } })).status(), `${at}: GET with the secret but no "Bearer "`).toBe(404)
  expect((await api.get(at, { headers: bearer(CRON_SECRET) })).status(), `${at}: GET with the desk's own secret as a Bearer`).toBe(404)
  // POST: refused without the secret or with a wrong one; like every change, a POST must name the desk as its Origin.
  expect((await api.post(at, { headers: { Origin: BASE } })).status(), `${at}: POST with no secret`).toBe(404)
  expect((await api.post(at, { headers: { Origin: BASE, 'x-desk-cron': `${CRON_SECRET}x` } })).status(), `${at}: POST with a wrong secret`).toBe(404)
  expect((await api.post(at, { headers: { 'x-desk-cron': CRON_SECRET } })).status(), `${at}: the secret but no Origin`).toBe(403)
  return [
    ['GET with the Bearer secret', await api.get(at, { headers: bearer(VERCEL_CRON_SECRET) })],
    ['POST with the secret', await api.post(at, { headers: { Origin: BASE, 'x-desk-cron': CRON_SECRET } })],
  ]
}

test('/api/health/nightly refuses without its secret and runs every job with it', async ({ playwright }) => {
  const api = await playwright.request.newContext({ baseURL: BASE })
  try {
    for (const [how, res] of await guarded(api, '/api/health/nightly')) {
      expect(res.status(), how).toBe(200)
      expect(res.headers()['cache-control'], how).toBe('no-store')
      const body = (await res.json()) as { ok: boolean; results: Record<string, unknown> }
      expect(body.ok, how).toBe(true)
      expect(Object.keys(body.results).sort(), how).toEqual(['activity', 'cycles', 'limits', 'outbox', 'outboxLinks', 'sessions', 'tokens', 'trim'])
      for (const [job, result] of Object.entries(body.results)) expect(result, `the ${job} job, ${how}`).not.toBe('failed')
    }
  } finally {
    await api.dispose()
  }
})

test('/api/health/flush refuses without its secret and sends the outbox with it', async ({ playwright }) => {
  const api = await playwright.request.newContext({ baseURL: BASE })
  try {
    for (const [how, res] of await guarded(api, '/api/health/flush')) {
      expect(res.status(), how).toBe(200)
      expect(res.headers()['cache-control'], how).toBe('no-store')
      // No email service in the tests: nothing goes out and nothing fails, the mail stays held.
      expect(await res.json(), how).toEqual({ ok: true, sent: 0, failed: 0 })
    }
  } finally {
    await api.dispose()
  }
})

test('/api/health/morning refuses without its secret and runs the morning round with it', async ({ playwright }) => {
  const api = await playwright.request.newContext({ baseURL: BASE })
  try {
    for (const [how, res] of await guarded(api, '/api/health/morning')) {
      expect(res.status(), how).toBe(200)
      expect(res.headers()['cache-control'], how).toBe('no-store')
      const body = (await res.json()) as { ok: boolean; results: { digest: { sent: number } } }
      expect(body.ok, how).toBe(true)
      expect(typeof body.results.digest.sent, how).toBe('number')
    }
  } finally {
    await api.dispose()
  }
})

// The specs numbered 20 and up run next, on this same desk: every seeded person must still sign in with the seeded
// password, at the seeded Level, and the desk must wear the demo's design.
test('the demo desk is left as the later specs expect it', async ({ stranger }) => {
  expect(await row("SELECT value FROM settings WHERE key = 'studio_theme'")).toEqual({ value: 'lavender' })
  expect((await row<{ value: string }>("SELECT value FROM settings WHERE key = 'design_mode'"))?.value ?? 'each').toBe('each')
  for (const who of people()) {
    expect(await row('SELECT level, active, must_change, theme, digest FROM users WHERE email = ?', who.email), who.name)
      .toEqual({ level: who.level, active: 1, must_change: 0, theme: 'lavender', digest: 1 })
    const page = await stranger()
    await signIn(page, who)
    expect(new URL(page.url()).pathname, who.name).toBe('/dashboard')
  }
})
