// Password hashing in lib/auth.ts: scrypt, stored as 's1$<salt hex>$<key hex>'. Nothing here touches the database.
import { randomBytes, scryptSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '@/lib/auth'

describe('hashPassword', () => {
  it('stores the scheme, a 16-byte salt and a 32-byte key', () => {
    const h = hashPassword('a long enough passphrase')
    expect(h).toMatch(/^s1\$[0-9a-f]{32}\$[0-9a-f]{64}$/)
  })
  it('salts every hash, so the same password never gives the same text', () => {
    expect(hashPassword('same password here')).not.toBe(hashPassword('same password here'))
  })
  it('never contains the password', () => {
    expect(hashPassword('VisibleSecret123')).not.toContain('VisibleSecret123')
  })
})

describe('verifyPassword', () => {
  it('accepts the right password and refuses a wrong one', () => {
    const h = hashPassword('correct horse battery')
    expect(verifyPassword('correct horse battery', h)).toBe(true)
    expect(verifyPassword('correct horse batterY', h)).toBe(false)
    expect(verifyPassword('', h)).toBe(false)
  })
  it('accepts a hash made the way lib/seed.ts makes them', () => {
    const salt = randomBytes(16)
    const stored = `s1$${salt.toString('hex')}$${scryptSync('seeded-password', salt, 32).toString('hex')}`
    expect(verifyPassword('seeded-password', stored)).toBe(true)
  })
  it('refuses stored text that is not one of its hashes, without throwing', () => {
    for (const stored of ['', 'plain', 's2$00$00', 's1$$', 's1$00$', 's1$00$00', '$$']) {
      expect(verifyPassword('anything', stored)).toBe(false)
    }
  })
})
