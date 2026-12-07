// The nightly tidy-up. On Vercel, Vercel Cron calls it once a day (vercel.json) with a GET carrying
// `Authorization: Bearer <CRON_SECRET>`; elsewhere send `x-desk-cron: <DESK_CRON_SECRET>` (see ../cron.ts).
// Without either secret set it does not exist. Each job runs on its own; one failing does not stop the others.
// The answer names jobs and counts only.
import { now, run } from '@/lib/db'
import { answer, fromCron, notFound } from '../cron'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// The jobs are small, but a long outbox or a slow bucket must not be cut off at the platform's default.
export const maxDuration = 300

type Job = () => Promise<unknown>

const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

// Imported when they run (dynamic import), so a broken module fails its own job and not the whole route.
// The outbox goes last: a slow mail server can then only cut short its own job, never the deletes or the Cycles.
const JOBS: Record<string, Job> = {
  // Sessions past their end date; the account code also clears idle ones as people sign in.
  sessions: async () => (await run('DELETE FROM sessions WHERE expires_at <= ?', now())).changes,
  // Set-password links that were used or have expired (a stored email whose link is gone is scrubbed below).
  tokens: async () => (await run('DELETE FROM reset_tokens WHERE used_at IS NOT NULL OR expires_at <= ?', now())).changes,
  // Unaudited activity (kind 'other': sign-ins and the like) keeps 400 days; the six audited kinds are kept for ever.
  activity: async () => (await run("DELETE FROM activity WHERE kind = 'other' AND at < ?", days(400))).changes,
  // Counts for the limiter and for failed sign-ins that no longer count, and old "forgotten password" asks.
  limits: async () =>
    (await run('DELETE FROM limit_hits WHERE until < ?', Date.now())).changes +
    (await run('DELETE FROM sign_in_tries WHERE since <= ?', new Date(Date.now() - 10 * 60_000).toISOString())).changes +
    (await run('DELETE FROM reset_asks WHERE at < ?', days(1))).changes,
  // The next Cycle of each Retainer Workstream whose month has come (made once; copies the repeating items).
  cycles: async () => (await import('@/lib/jobs/cycles')).makeDueCycles(),
  // Email waiting in the outbox (sends nothing when no email service is set up). It takes no new email after two
  // minutes, so the route ends well inside its five.
  outbox: async () => await (await import('@/lib/notify/mail')).flushOutbox(200, 120_000),
  // Set-password links taken out of stored emails once sent, used, expired or a week old.
  outboxLinks: async () => await (await import('@/lib/notify/mail')).scrubOldLinks(),
}

async function nightly(request: Request) {
  if (!fromCron(request)) return notFound()
  const results: Record<string, unknown> = {}
  let ok = true
  for (const [name, job] of Object.entries(JOBS)) {
    try {
      results[name] = (await job()) ?? 'done'
    } catch (e) {
      console.error(`Nightly job "${name}" failed:`, e instanceof Error ? e.message : e)
      results[name] = 'failed'
      ok = false
    }
  }
  return answer({ ok, results }, ok ? 200 : 500)
}

// GET is what Vercel Cron sends; POST stays for anything that called it the old way.
export const GET = nightly
export const POST = nightly
