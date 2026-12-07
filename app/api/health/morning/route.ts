// The morning round. On Vercel, Vercel Cron calls it once a day (8:00 am India time) (vercel.json) with a GET carrying
// `Authorization: Bearer <CRON_SECRET>`; elsewhere send `x-desk-cron: <DESK_CRON_SECRET>` (see ../cron.ts).
// Without either secret set it does not exist. Each job runs on its own; one failing does not stop the others.
// The answer names jobs and counts only.
import { answer, fromCron, notFound } from '../cron'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// A long list of people or a slow mail service must not be cut off at the platform's default.
export const maxDuration = 300

type Job = () => Promise<unknown>

// Imported when they run (dynamic import), so a broken module fails its own job and not the whole route.
const JOBS: Record<string, Job> = {
  // One notice and email each to people with a task due today or overdue (who have not switched it off).
  digest: async () => (await import('@/lib/jobs/digest')).sendMorningDigest(),
}

async function morning(request: Request) {
  if (!fromCron(request)) return notFound()
  const results: Record<string, unknown> = {}
  let ok = true
  for (const [name, job] of Object.entries(JOBS)) {
    try {
      results[name] = (await job()) ?? 'done'
    } catch (e) {
      console.error(`Morning job "${name}" failed:`, e instanceof Error ? e.message : e)
      results[name] = 'failed'
      ok = false
    }
  }
  return answer({ ok, results }, ok ? 200 : 500)
}

// GET is what Vercel Cron sends; POST stays for anything that called it the old way.
export const GET = morning
export const POST = morning
