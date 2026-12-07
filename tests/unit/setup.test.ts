// app/setup: the code that keeps a stranger from claiming a new desk is long enough, and wrong guesses are counted.
// next/headers and next/navigation are replaced here, so the action runs outside a request.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { useTempDb } from './helpers/tempdb'

const sender = vi.hoisted(() => ({ ip: '203.0.113.9' }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers({ 'x-forwarded-for': sender.ip }),
}))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`)
  },
}))

const temp = useTempDb('ddesk_usetup')
afterAll(() => temp.done())
afterEach(() => vi.unstubAllEnvs())

let code: typeof import('@/app/setup/code')
let actions: typeof import('@/app/setup/actions')
beforeAll(async () => {
  code = await import('@/app/setup/code')
  actions = await import('@/app/setup/actions')
})

describe('setupCodeState', () => {
  it('in production a code shorter than 12 characters counts as missing; 12 or more is asked for', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('DESK_SETUP_CODE', '12345678901')
    expect(code.setupCodeState()).toBe('missing')
    vi.stubEnv('DESK_SETUP_CODE', ' 12345678901 ')
    expect(code.setupCodeState()).toBe('missing')
    vi.stubEnv('DESK_SETUP_CODE', '123456789012')
    expect(code.setupCodeState()).toBe('ask')
    vi.stubEnv('DESK_SETUP_CODE', '')
    expect(code.setupCodeState()).toBe('missing')
  })

  it('on a local copy no code is needed, and a short one is still asked for', () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('DESK_SETUP_CODE', '')
    expect(code.setupCodeState()).toBe('none')
    vi.stubEnv('DESK_SETUP_CODE', 'short')
    expect(code.setupCodeState()).toBe('ask')
  })

  it('the refusal says what to do on Vercel as well as on a machine of your own', () => {
    expect(code.MISSING_CODE).toContain('This desk is not ready to set up yet. The owner sets DESK_SETUP_CODE')
    expect(code.MISSING_CODE).toContain('12 characters')
    expect(code.MISSING_CODE).toContain('Environment Variables')
    expect(code.MISSING_CODE).toContain('Redeploy')
  })
})

describe('guessing the setup code', () => {
  const CODE = 'blue-heron-setup-7731'
  const form = (c: string) => {
    const f = new FormData()
    for (const [k, v] of Object.entries({ code: c, name: 'Lalitha Iyer', email: 'lalitha@new-desk.example', password: 'Kettle-a1b2c3-river', again: 'Kettle-a1b2c3-river' })) f.set(k, v)
    return f
  }

  it('ten tries in ten minutes from one sender; the eleventh is refused even with the right code, and nobody is made', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('DESK_SETUP_CODE', CODE)
    sender.ip = '203.0.113.9'
    for (let i = 0; i < 10; i++) expect(await actions.makeFirstAdmin({ error: null }, form(`wrong-guess-${i}`))).toEqual({ error: 'That setup code is not right.' })
    const tooMany = { error: 'Too many tries. Wait ten minutes and try again.' }
    expect(await actions.makeFirstAdmin({ error: null }, form('wrong-guess-10'))).toEqual(tooMany)
    expect(await actions.makeFirstAdmin({ error: null }, form(CODE))).toEqual(tooMany)
    const { get } = await import('@/lib/db')
    expect((await get<{ n: number }>('SELECT count(*)::int AS n FROM users'))?.n).toBe(0)

    // Another sender has tries of its own, and the right code makes the first Admin.
    sender.ip = '198.51.100.4'
    expect(await actions.makeFirstAdmin({ error: null }, form('wrong-again'))).toEqual({ error: 'That setup code is not right.' })
    await expect(actions.makeFirstAdmin({ error: null }, form(CODE))).rejects.toThrow(/redirect to/)
    expect((await get<{ n: number }>('SELECT count(*)::int AS n FROM users'))?.n).toBe(1)
  })
})
