// A small limiter kept in the database, so it holds across restarts and every server process sees the same counts.
// Use it on sensitive actions, with a key that says what and who:
//
//   if (!allow(`reset:${email}`, 5, 3600)) return { ok: false, error: 'Too many tries. Wait an hour and try again.' }
//   if (!allow(`client-login:${user.id}`, 30, 600)) return { ok: false, error: 'Too many at once. Try again soon.' }
//
// Each allowed call counts once; a refused call does not count, so waiting out the window always works.
// Use one window per key, and call it outside tx() (it runs its own transaction).
import { get, run, tx } from '@/lib/db'

/** True (and counted) when `key` has been allowed fewer than `max` times in the last `windowSeconds`. */
export async function allow(key: string, max: number, windowSeconds: number): Promise<boolean> {
  if (!key || max < 1 || windowSeconds < 1) return false
  const k = key.slice(0, 200)
  const at = Date.now()
  const since = at - windowSeconds * 1000
  const allowed = await tx(async () => {
    // One key at a time: a lock held until this transaction ends, so two requests at once cannot both take the
    // last slot (each waits for the other's count and insert to be committed before counting).
    await run('SELECT pg_advisory_xact_lock(hashtext(?::text))', `limit:${k}`)
    await run('DELETE FROM limit_hits WHERE key = ? AND at <= ?', k, since)
    const n = (await get<{ n: number }>('SELECT count(*) AS n FROM limit_hits WHERE key = ? AND at > ?', k, since))?.n ?? 0
    if (n >= max) return false
    await run('INSERT INTO limit_hits (key, at, until) VALUES (?, ?, ?)', k, at, at + windowSeconds * 1000)
    return true
  })
  // Now and then, clear rows of every key that no longer count, so the table stays small. Outside the transaction,
  // so it never holds other keys' rows while this key's lock is held.
  if (Math.random() < 0.02) {
    try {
      await run('DELETE FROM limit_hits WHERE until < ?', at)
    } catch {
      // Tidying only; the next call tries again.
    }
  }
  return allowed
}
