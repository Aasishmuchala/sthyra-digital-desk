// The setup code that keeps a stranger from claiming a new desk at /setup. Read from the environment here only.
//   DESK_SETUP_CODE   the code the first admin types in. Required in production, at least 12 characters (a shorter one
//                     counts as not set); not needed on a local copy.
import { createHash, timingSafeEqual } from 'node:crypto'

/** The shortest setup code production accepts. */
export const MIN_CODE = 12

/** 'ask' when the form must ask for the code, 'missing' when production has none set (refuse), 'none' locally. */
export function setupCodeState(): 'ask' | 'missing' | 'none' {
  const set = process.env.DESK_SETUP_CODE?.trim() ?? ''
  if (process.env.NODE_ENV === 'production') return set.length >= MIN_CODE ? 'ask' : 'missing'
  return set ? 'ask' : 'none'
}

/** True when the given code matches DESK_SETUP_CODE (compared in constant time; both sides hashed first). */
export function setupCodeMatches(given: unknown): boolean {
  const want = process.env.DESK_SETUP_CODE?.trim()
  if (!want || typeof given !== 'string') return false
  const a = createHash('sha256').update(given.trim()).digest()
  const b = createHash('sha256').update(want).digest()
  return timingSafeEqual(a, b)
}

export const MISSING_CODE =
  'This desk is not ready to set up yet. The owner sets DESK_SETUP_CODE, at least 12 characters (on Vercel: the project\'s Settings, Environment Variables, then Redeploy; on a machine of your own: the settings file, then a restart), and then uses that code here.'
