// lib/people.ts: the operations on people, their rules and messages.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { User } from '@/lib/types'
import { useTempDb } from './helpers/tempdb'
import type { World } from './helpers/world'

const temp = useTempDb('ddesk_upeople')
const db = await import('@/lib/db')
const people = await import('@/lib/people')

let w: World
const NO = { ok: false, error: 'You cannot do that.' }
const row = (id: string) => db.get<Record<string, string | number | null>>('SELECT * FROM users WHERE id = ?', id)
const outbox = () => db.all<{ kind: string; to_email: string }>("SELECT kind, to_email FROM outbox WHERE kind = 'invite'")
const depts = async (id: string) => (await db.all<{ department: string }>('SELECT department FROM user_departments WHERE user_id = ? ORDER BY department', id)).map((d) => d.department)
const session = (id: string, user: string) =>
  db.run('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', id, user, '2026-12-01T00:00:00Z', '2030-01-01T00:00:00Z')
const sessions = async (user: string) => (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', user))?.n

beforeAll(async () => {
  const { makeWorld } = await import('./helpers/world')
  w = await makeWorld()
})
afterAll(() => temp.done())

describe('addPerson', () => {
  it('makes a Member with an invite link, two Departments and one invite email', async () => {
    const r = await people.addPerson(w.admin, { name: 'Nia New', email: ' Nia@Sthyra.test ', job: 'Designer', phone: '98450 00000', level: 'member', departments: ['creative', 'marketing'] })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.link).toContain('/reset/')
    const u = await db.get<{ id: string }>("SELECT id FROM users WHERE email = 'nia@sthyra.test'")
    expect(await row(u!.id)).toMatchObject({ level: 'member', theme: 'lavender', name: 'Nia New', job: 'Designer', phone: '98450 00000', active: 1 })
    expect(await depts(u!.id)).toEqual(['creative', 'marketing'])
    const mail = await outbox()
    expect(mail).toHaveLength(1)
    expect(mail[0].to_email).toBe('nia@sthyra.test')
  })

  it('refuses a Manager, a Member and the wrong details', async () => {
    const input = { name: 'X', email: 'x@sthyra.test', level: 'member', departments: [] }
    expect(await people.addPerson(w.manager, input)).toEqual(NO)
    expect(await people.addPerson(w.memberA, input)).toEqual(NO)
    expect(await people.addPerson(w.admin, { ...input, level: 'client' })).toEqual({ ok: false, error: 'Choose a Level.' })
    expect(await people.addPerson(w.admin, { ...input, name: '  ' })).toMatchObject({ ok: false })
    expect(await people.addPerson(w.admin, { ...input, email: 'nope' })).toEqual({ ok: false, error: 'That email does not look right.' })
    expect(await people.addPerson(w.admin, { ...input, email: w.manager.email })).toEqual({ ok: false, error: 'That email is already in use.' })
    expect(await people.addPerson(w.admin, { ...input, departments: ['sales' as never] })).toMatchObject({ ok: false })
  })

  it('starts a new person with the design the studio has chosen', async () => {
    const themes = await import('@/lib/themes')
    const added = async (email: string) => {
      const r = await people.addPerson(w.admin, { name: 'New Person', email, level: 'member', departments: [] })
      expect(r.ok).toBe(true)
      return (await db.get<{ theme: string }>('SELECT theme FROM users WHERE email = ?', email))?.theme
    }
    await themes.setSetting('studio_theme', 'marble')
    expect(await added('marble@sthyra.test')).toBe('marble')
    // A stored value that is not one of the designs: the new person gets the fallback design.
    await themes.setSetting('studio_theme', 'no-such-design')
    expect(await added('fallback@sthyra.test')).toBe(themes.DEFAULT_THEME)
    await themes.setSetting('studio_theme', themes.DEFAULT_THEME)
  })
})

describe('Levels and access', () => {
  it('will not demote or switch off the only Admin, or yourself', async () => {
    expect(await people.changeLevel(w.admin, w.admin.id, 'manager')).toEqual({ ok: false, error: 'You cannot demote yourself.' })
    expect(await people.setAccess(w.admin, w.admin.id, false)).toEqual({ ok: false, error: 'You cannot switch yourself off.' })
    expect(await people.changeLevel(w.manager, w.admin.id, 'member')).toEqual(NO)
    // The guard itself: the actor object is stale (its Admin was switched off meanwhile), the target is the only active Admin.
    const second = { ...w.manager, level: 'admin' as const }
    await db.run("UPDATE users SET level = 'admin' WHERE id = ?", w.manager.id)
    expect(await people.setAccess(second, w.admin.id, false)).toEqual({ ok: true, data: null })
    expect(await people.changeLevel(w.admin, second.id, 'member')).toEqual({ ok: false, error: 'There must always be one active Admin.' })
    expect(await people.setAccess(w.admin, second.id, false)).toEqual({ ok: false, error: 'There must always be one active Admin.' })
    await people.setAccess(second, w.admin.id, true)
    await db.run("UPDATE users SET level = 'manager' WHERE id = ?", w.manager.id)
  })

  it('two Admins demoting, or switching off, each other at the same moment: one goes through, one Admin remains', async () => {
    const LAST = { ok: false, error: 'There must always be one active Admin.' }
    const OK = { ok: true, data: null }
    const id = db.newId()
    await db.run(
      "INSERT INTO users (id, email, name, level, theme, active, password_hash, created_at) VALUES (?, 'bea.admin@world.test', 'Bea Admin', 'admin', 'lavender', 1, 'unusable', ?)",
      id, '2026-11-02T04:30:00.000Z',
    )
    const a = w.admin
    const b: User = { ...w.admin, id, email: 'bea.admin@world.test', name: 'Bea Admin' }
    const both = () => db.run("UPDATE users SET level = 'admin', active = 1 WHERE id IN (?, ?)", a.id, b.id)
    const admins = async () => (await db.get<{ n: number }>("SELECT COUNT(*)::int AS n FROM users WHERE level = 'admin' AND active = 1"))!.n
    const rounds: Record<string, number[]> = { changeLevel: [], setAccess: [] }
    for (let i = 0; i < 20; i++) {
      for (const name of ['changeLevel', 'setAccess'] as const) {
        await both()
        const results =
          name === 'changeLevel'
            ? await Promise.all([people.changeLevel(a, b.id, 'manager'), people.changeLevel(b, a.id, 'manager')])
            : await Promise.all([people.setAccess(a, b.id, false), people.setAccess(b, a.id, false)])
        const oneEach = results.filter((r) => JSON.stringify(r) === JSON.stringify(OK)).length === 1 && results.some((r) => JSON.stringify(r) === JSON.stringify(LAST))
        if (!oneEach || (await admins()) !== 1) rounds[name].push(i)
      }
    }
    await both()
    await db.run("UPDATE users SET level = 'manager', active = 0 WHERE id = ?", b.id)
    expect(rounds, 'the rounds in which both went through, or no Admin was left').toEqual({ changeLevel: [], setAccess: [] })
  })

  it('a change of Level ends the sessions and is audited', async () => {
    await session('s1', w.outsider.id)
    expect(await people.changeLevel(w.admin, w.outsider.id, 'manager')).toEqual({ ok: true, data: null })
    expect(await sessions(w.outsider.id)).toBe(0)
    expect((await row(w.outsider.id))?.level).toBe('manager')
    expect(await db.get("SELECT 1 FROM activity WHERE what = 'Changed a Level'")).toBeTruthy()
    expect(await people.changeLevel(w.admin, w.outsider.id, 'client')).toEqual({ ok: false, error: 'Choose a Level.' })
    expect(await people.changeLevel(w.admin, w.clientLevel.id, 'member')).toEqual({ ok: false, error: 'That person was not found.' })
    await people.changeLevel(w.admin, w.outsider.id, 'member')
  })

  it('switching access off ends sessions; resetPassword needs access on', async () => {
    await session('s2', w.memberB.id)
    expect(await people.setAccess(w.admin, w.memberB.id, false)).toEqual({ ok: true, data: null })
    expect(await sessions(w.memberB.id)).toBe(0)
    expect(await people.resetPassword(w.admin, w.memberB.id)).toEqual({ ok: false, error: 'Switch their access on first.' })
    await people.setAccess(w.admin, w.memberB.id, true)
    await session('s3', w.memberB.id)
    const r = await people.resetPassword(w.admin, w.memberB.id)
    expect(r.ok && r.data.link).toContain('/reset/')
    expect(await sessions(w.memberB.id)).toBe(0)
    expect(await people.resetPassword(w.manager, w.memberB.id)).toEqual(NO)
  })

  it('a new set-password link is emailed to the person as well as shown once', async () => {
    const mine = async () => (await outbox()).filter((m) => m.to_email === w.memberB.email).length
    const before = await mine()
    const r = await people.resetPassword(w.admin, w.memberB.id)
    expect(r.ok && r.data.link).toContain('/reset/')
    expect(await mine()).toBe(before + 1)
    // A person whose login is switched off is refused, and nothing is queued for them.
    await people.setAccess(w.admin, w.memberB.id, false)
    expect(await people.resetPassword(w.admin, w.memberB.id)).toEqual({ ok: false, error: 'Switch their access on first.' })
    expect(await mine()).toBe(before + 1)
    await people.setAccess(w.admin, w.memberB.id, true)
  })
})

describe('Departments, invitations, profile', () => {
  it('setDepartments replaces the list; Admin only', async () => {
    expect(await people.setDepartments(w.admin, w.memberA.id, ['development', 'creative'])).toEqual({ ok: true, data: null })
    expect(await depts(w.memberA.id)).toEqual(['creative', 'development'])
    await people.setDepartments(w.admin, w.memberA.id, [])
    expect(await depts(w.memberA.id)).toEqual([])
    expect(await people.setDepartments(w.manager, w.memberA.id, ['creative'])).toEqual(NO)
  })

  it('resends and cancels an invitation only before first sign-in', async () => {
    const added = await people.addPerson(w.admin, { name: 'Omi Pending', email: 'omi@sthyra.test', level: 'member', departments: [] })
    const id = (await db.get<{ id: string }>("SELECT id FROM users WHERE email = 'omi@sthyra.test'"))!.id
    const before = (await outbox()).length
    const again = await people.resendInvite(w.admin, id)
    expect(again.ok && again.data.link).toContain('/reset/')
    expect(again.ok && added.ok && again.data.link !== added.data.link).toBe(true)
    expect((await outbox()).length).toBe(before + 1)
    expect(await people.resendInvite(w.manager, id)).toEqual(NO)
    expect(await people.cancelInvite(w.manager, id)).toEqual(NO)
    expect(await people.cancelInvite(w.admin, id)).toEqual({ ok: true, data: null })
    expect((await row(id))?.active).toBe(0)
    expect(await db.get('SELECT 1 FROM reset_tokens WHERE user_id = ? AND used_at IS NULL', id)).toBeUndefined()
    await db.run("UPDATE users SET last_sign_in_at = '2026-12-01T00:00:00Z' WHERE id = ?", w.memberA.id)
    expect(await people.resendInvite(w.admin, w.memberA.id)).toEqual({ ok: false, error: 'That person has already signed in.' })
    expect(await people.cancelInvite(w.admin, w.memberA.id)).toEqual({ ok: false, error: 'That person has already signed in.' })
  })

  it('updateProfile: an Admin for anyone, anyone for themselves, no one else', async () => {
    const p = { name: 'Arjun M', job: 'Designer', phone: '99000 11111' }
    expect(await people.updateProfile(w.memberA, w.memberB.id, p)).toEqual(NO)
    expect(await people.updateProfile(w.manager, w.memberB.id, p)).toEqual(NO)
    expect(await people.updateProfile(w.memberA, w.memberA.id, p)).toEqual({ ok: true, data: null })
    expect(await row(w.memberA.id)).toMatchObject({ name: 'Arjun M', job: 'Designer', phone: '99000 11111' })
    expect(await people.updateProfile(w.admin, w.memberB.id, { ...p, name: 'Bela B' })).toEqual({ ok: true, data: null })
    expect(await people.updateProfile(w.memberA, w.memberA.id, { ...p, name: '' })).toMatchObject({ ok: false })
    expect(await people.updateProfile(w.inactive, w.inactive.id, p)).toEqual(NO)
  })

  it('setDigest changes only the actor', async () => {
    expect(await people.setDigest(w.memberA, false)).toEqual({ ok: true, data: null })
    expect((await row(w.memberA.id))?.digest).toBe(0)
    expect((await row(w.memberB.id))?.digest).toBe(1)
    await people.setDigest(w.memberA as User, true)
    expect((await row(w.memberA.id))?.digest).toBe(1)
    expect(await people.setDigest(w.inactive, false)).toEqual(NO)
  })
})

describe('wrong-shaped arguments', () => {
  it('answers a refusal, and throws nothing, for an id or an input that is not what it should be', async () => {
    // What a tampered call to a server action can send (none at all arrives as undefined).
    const ids: unknown[] = [undefined, null, 5, {}, [], 'x'.repeat(5000)]
    const inputs: unknown[] = [undefined, 'text', null, []]
    const GONE = { ok: false, error: 'That person was not found.' }
    const BAD = { ok: false, error: 'Check the details and try again.' }
    const me = w.admin
    const byId: [string, (bad: string) => Promise<unknown>][] = [
      ['changeLevel', (bad) => people.changeLevel(me, bad, 'manager')],
      ['setAccess', (bad) => people.setAccess(me, bad, false)],
      ['resetPassword', (bad) => people.resetPassword(me, bad)],
      ['setDepartments', (bad) => people.setDepartments(me, bad, ['creative'])],
      ['resendInvite', (bad) => people.resendInvite(me, bad)],
      ['cancelInvite', (bad) => people.cancelInvite(me, bad)],
      ['updateProfile', (bad) => people.updateProfile(me, bad, { name: 'Renamed', job: '', phone: '' })],
    ]
    const users = () => db.all('SELECT * FROM users ORDER BY id')
    const was = await users()
    for (const [name, call] of byId) {
      for (const bad of ids) expect(await call(bad as string), `${name}(${JSON.stringify(bad)?.slice(0, 12)})`).toEqual(GONE)
    }
    for (const bad of inputs) {
      expect(await people.addPerson(me, bad as never), `addPerson(${JSON.stringify(bad)})`).toEqual(BAD)
      expect(await people.updateProfile(me, w.memberA.id, bad as never), `updateProfile(${JSON.stringify(bad)})`).toEqual(BAD)
    }
    expect(await users()).toEqual(was)
  })
})
