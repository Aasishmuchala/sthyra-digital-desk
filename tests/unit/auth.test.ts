// lib/auth.ts: password hashing, and sign-in at the one door (a client is refused like a wrong password).
// next/headers is replaced by a cookie jar and request headers kept in this file, so signIn and currentUser run
// outside a request.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { put, useTempDb } from './helpers/tempdb'

const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.7' }),
}))

let temp: { done: () => Promise<void> }
let auth: typeof import('@/lib/auth')
let db: typeof import('@/lib/db')

const PASSWORD = 'a long enough passphrase'

beforeAll(async () => {
  temp = useTempDb('ddesk_uauth')
  db = await import('@/lib/db')
  auth = await import('@/lib/auth')
  const hash = auth.hashPassword(PASSWORD)
  for (const [id, level] of [['u-admin', 'admin'], ['u-member', 'member'], ['u-client', 'client']] as const) {
    await put('users', { id, email: `${id}@example.com`, name: id, level, password_hash: hash, created_at: db.now() })
  }
}, 120_000)

afterAll(async () => {
  await temp.done()
})

beforeEach(() => {
  jar.clear()
})

describe('hashPassword and verifyPassword', () => {
  it('round-trip: the right password matches its hash', () => {
    const h = auth.hashPassword('correct horse battery')
    expect(h).toMatch(/^s1\$[0-9a-f]{32}\$[0-9a-f]{64}$/)
    expect(auth.verifyPassword('correct horse battery', h)).toBe(true)
  })
  it('a wrong password fails', () => {
    const h = auth.hashPassword('correct horse battery')
    expect(auth.verifyPassword('correct horse batterY', h)).toBe(false)
    expect(auth.verifyPassword('', h)).toBe(false)
  })
})

describe('signIn', () => {
  it('admits an admin and a member, sets the ddesk cookie, and currentUser answers with their level', async () => {
    for (const id of ['u-admin', 'u-member']) {
      jar.clear()
      const user = await auth.signIn(`${id}@example.com`, PASSWORD)
      expect(user?.id).toBe(id)
      expect([...jar.keys()]).toEqual(['ddesk_session'])
      const me = await auth.currentUser()
      expect(me?.id).toBe(id)
      expect(me?.level).toBe(id === 'u-admin' ? 'admin' : 'member')
      expect(me).not.toHaveProperty('password_hash')
    }
  })

  it('refuses a wrong password, and counts the failure', async () => {
    expect(await auth.signIn('u-member@example.com', 'not the password')).toBeNull()
    expect(jar.size).toBe(0)
    const tries = await db.all<{ n: number }>('SELECT n FROM sign_in_tries')
    expect(tries.map((t) => t.n)).toContain(1)
  })

  it('refuses a client with the right password through the same counted failure', async () => {
    const before = (await db.get<{ n: number }>("SELECT count(*) AS n FROM limit_hits WHERE key LIKE 'sign-in-fail:%'"))!.n
    expect(await auth.signIn('u-client@example.com', PASSWORD)).toBeNull()
    expect(jar.size).toBe(0)
    const after = (await db.get<{ n: number }>("SELECT count(*) AS n FROM limit_hits WHERE key LIKE 'sign-in-fail:%'"))!.n
    expect(after).toBe(before + 1)
    expect((await db.get<{ n: number }>("SELECT count(*) AS n FROM sessions WHERE user_id = 'u-client'"))!.n).toBe(0)
    expect(await db.get("SELECT what FROM activity WHERE what = 'Sign-in failed' AND detail = 'u-client@example.com'")).toBeTruthy()
  })
})

describe('senderAddress: where a request came from', () => {
  it('takes the last x-forwarded-for entry (our proxy’s), then x-real-ip, then the caller’s fallback', async () => {
    const { senderAddress } = await import('@/lib/security/sender')
    expect(senderAddress('1.1.1.1, 9.9.9.9', null, 'local')).toBe('9.9.9.9')
    expect(senderAddress(' 9.9.9.9 ', '5.5.5.5', 'local')).toBe('9.9.9.9')
    expect(senderAddress(null, '5.5.5.5', 'local')).toBe('5.5.5.5')
    expect(senderAddress(' , ', ' 5.5.5.5 ', 'local')).toBe('5.5.5.5')
    expect(senderAddress(null, null, 'local')).toBe('local')
    expect(senderAddress('', '', null)).toBeNull()
  })
})

describe('the session cookie', () => {
  const name = async (vars: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v)
    try {
      jar.clear()
      await auth.signIn('u-member@example.com', PASSWORD)
      return [...jar.keys()]
    } finally {
      vi.unstubAllEnvs()
    }
  }

  it('is __Host- in production, and DESK_INSECURE_COOKIES=1 drops it only off Vercel', async () => {
    expect(await name({ NODE_ENV: 'production', DESK_INSECURE_COOKIES: undefined, VERCEL: undefined })).toEqual(['__Host-ddesk_session'])
    expect(await name({ NODE_ENV: 'production', DESK_INSECURE_COOKIES: '1', VERCEL: undefined })).toEqual(['ddesk_session'])
    expect(await name({ NODE_ENV: 'production', DESK_INSECURE_COOKIES: '1', VERCEL: '1' })).toEqual(['__Host-ddesk_session'])
  })
})
