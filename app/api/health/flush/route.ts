// Sends email waiting in the outbox. On Vercel, Vercel Cron calls it every five minutes (vercel.json; a paid Vercel
// plan is needed for that, Hobby allows only daily jobs) as a backstop: each request that queues mail also sends it
// right after answering (lib/notify). Same secrets as the nightly route (see ../cron.ts). Answers counts only.
import { answer, fromCron, notFound } from '../cron'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function flush(request: Request) {
  if (!fromCron(request)) return notFound()
  try {
    const { flushOutbox } = await import('@/lib/notify/mail')
    // Takes no new email after 30 seconds (the default), so the route ends inside its minute.
    const { sent, failed } = await flushOutbox(50)
    return answer({ ok: true, sent, failed })
  } catch (e) {
    console.error('Outbox flush failed:', e instanceof Error ? e.message : e)
    return answer({ ok: false }, 500)
  }
}

export const GET = flush
export const POST = flush
