// The password rule, in one place. Every form that sets a password calls checkPassword; every place that
// makes a password for someone else calls generatePassword.
import { randomInt } from 'node:crypto'

export const MIN_LENGTH = 10
export const MAX_LENGTH = 200

// The most common passwords that are long enough to pass the length rule. Compared in lower case.
const COMMON = new Set([
  '1234567890', '12345678910', '123456789a', '0123456789', '0987654321', '1111111111', '0000000000', '1234512345',
  '1q2w3e4r5t', '1qaz2wsx3edc', 'qwertyuiop', 'qwerty1234', 'qwerty12345', 'qwerty123456', 'asdfghjkl1', 'asdfghjkl;',
  'zxcvbnm123', 'qazwsxedc1', 'qazwsxedcrfv', 'password12', 'password123', 'password1234', 'password!1', 'password@123',
  'passw0rd123', 'p@ssw0rd123', 'p@ssword123', 'iloveyou12', 'iloveyou123', 'letmein123', 'welcome123', 'welcome@123',
  'welcome1234', 'admin12345', 'admin@1234', 'admin@12345', 'administrator', 'changeme123', 'football12', 'football123',
  'baseball123', 'basketball', 'starwars123', 'sunshine123', 'princess123', 'superman123', 'trustno1234', 'monkey12345',
  'dragon12345', 'master12345', 'abc1234567', 'abcd123456', 'abcdefghij', 'abcdef1234', 'india12345', 'india@123',
  'bangalore123', 'mumbai12345', 'cricket123', 'sachin1234', 'krishna123', 'hanuman123', 'omsairam123', 'jaishreeram',
  'sthyra12345', 'sthyra@123', 'sthyrastudio', 'sthyrastudios', 'computer123', 'internet123', 'whatever123', 'michael123',
  'jennifer123', 'charlie123', 'samsung123', 'iphone1234', 'google1234', 'facebook123', 'liverpool1', 'chelsea123',
  'arsenal123', 'manchester', 'newyork123', 'loveyou123', 'mylove1234', 'mypassword', 'mypassword1', 'secret1234',
  'qwer1234qwer', '1234qwerasdf', 'aaaaaaaaaa', 'abcabcabcabc', 'test123456', 'testing123', 'demo123456', 'guest12345',
])

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * The password rule. Returns null when the password is fine, or a plain sentence saying why not.
 * `who` is the person it is for, so their own email or name can be refused.
 */
export function checkPassword(pw: string, who?: { email?: string | null; name?: string | null }): string | null {
  if (typeof pw !== 'string' || pw.length < MIN_LENGTH) return `Use at least ${MIN_LENGTH} characters.`
  if (pw.length > MAX_LENGTH) return `Use at most ${MAX_LENGTH} characters.`
  const lower = pw.toLowerCase()
  if (COMMON.has(lower) || new Set(lower).size <= 2) return 'That password is too easy to guess. Choose another.'
  const plain = squash(pw)
  const email = (who?.email ?? '').trim().toLowerCase()
  const local = squash(email.split('@')[0] ?? '')
  const name = squash(who?.name ?? '')
  if (email && (lower.includes(email) || (local.length >= 4 && plain.includes(local)))) {
    return 'Do not use your email address in your password.'
  }
  if (name.length >= 4 && plain.includes(name)) return 'Do not use your name in your password.'
  return null
}

// No look-alikes: no 0/O/o, 1/l/I.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'

/** A new random password for someone else to be given: 16 characters, easy to read aloud and type. */
export function generatePassword(): string {
  let p = ''
  for (let i = 0; i < 16; i++) p += ALPHABET[randomInt(ALPHABET.length)]
  return p
}
