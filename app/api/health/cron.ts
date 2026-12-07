// Who may start the timed jobs (app/api/health/nightly, flush and morning).
//   On Vercel: Vercel Cron sends a GET with `Authorization: Bearer <CRON_SECRET>` (CRON_SECRET set in the project).
//   On this Mac or any other machine: the header `x-desk-cron: <DESK_CRON_SECRET>`.
// A secret shorter than 16 characters counts as not set. With neither set, the routes do not exist (404).
import { createHash, timingSafeEqual } from 'node:crypto'

/** Equal in constant time (both sides hashed first, so their lengths never leak either). */
function sameSecret(given: string, secret: string): boolean {
  const a = createHash('sha256').update(given).digest()
  const b = createHash('sha256').update(secret).digest()
  return timingSafeEqual(a, b)
}

const secretOf = (name: string): string | null => {
  const v = process.env[name]?.trim()
  return v && v.length >= 16 ? v : null
}

/** True when the request carries one of the two secrets. */
export function fromCron(request: Request): boolean {
  const vercel = secretOf('CRON_SECRET')
  const local = secretOf('DESK_CRON_SECRET')
  let ok = false
  // Both checks always run when their secret is set, so the answer time does not say which one matched.
  if (vercel && sameSecret(request.headers.get('authorization') ?? '', `Bearer ${vercel}`)) ok = true
  if (local && sameSecret(request.headers.get('x-desk-cron') ?? '', local)) ok = true
  return ok
}

export const answer = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export const notFound = () => answer({ error: 'Not found.' }, 404)
