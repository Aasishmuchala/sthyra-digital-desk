// lib/team.ts directory on the seeded demo desk: who is still invited, Active Projects only, who manages what.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useTempDb } from './helpers/tempdb'
import type { User } from '@/lib/types'

let temp: { dir: string; done: () => Promise<void> }
let db: typeof import('@/lib/db')
let team: typeof import('@/lib/team')
let ishaan: User
let zoya: User

const person = async (name: string): Promise<User> => {
  const u = await db.get<User>('SELECT id, email, name, level, job, theme, active, client_id FROM users WHERE name = ?', name)
  if (!u) throw new Error(`no ${name}`)
  return u
}

beforeAll(async () => {
  temp = useTempDb('ddesk_uteamdemo')
  process.env.DESK_DEMO = '1' // before the first import: the demo desk is seeded when the tables are made
  db = await import('@/lib/db')
  team = await import('@/lib/team')
  await db.get('SELECT 1 AS one')
  ishaan = await person('Ishaan Rao')
  zoya = await person('Zoya Fernandes')
}, 120_000)

afterAll(async () => {
  await temp.done()
})

describe('directory on the demo desk', () => {
  it('Aditi Bose is the only person still invited, with the day of the invite', async () => {
    const d = await team.directory(ishaan)
    expect(d.filter((p) => p.pending).map((p) => p.name)).toEqual(['Aditi Bose'])
    expect(d.find((p) => p.name === 'Aditi Bose')!.invited_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('lists Active Projects only, and who manages them', async () => {
    const d = await team.directory(ishaan)
    const kabir = d.find((p) => p.name === 'Kabir Sethi')!
    expect(kabir.manages).toEqual(['SD-26-012', 'SD-26-013', 'SD-26-014'])
    expect(kabir.projects).not.toContain('SD-26-010')
    expect(kabir.projects).not.toContain('SD-26-004')
    expect(kabir.projects).not.toContain('SD-26-008')
    const meera = d.find((p) => p.name === 'Meera Pillai')!
    expect(meera.manages).toEqual(['SD-26-009', 'SD-26-011', 'SD-26-015'])
    const z = d.find((p) => p.name === 'Zoya Fernandes')!
    expect(z.projects).toEqual(['SD-26-011'])
    expect(z.manages).toEqual([])
  })

  it('a Member learns nothing about Projects they are not on', async () => {
    const d = await team.directory(zoya)
    expect(d.find((p) => p.name === 'Meera Pillai')!.manages).toEqual(['SD-26-011'])
    expect(d.find((p) => p.name === 'Kabir Sethi')!.manages).toEqual([])
    for (const p of d) {
      for (const code of [...p.projects, ...p.manages]) expect(code).toBe('SD-26-011')
    }
  })
})
