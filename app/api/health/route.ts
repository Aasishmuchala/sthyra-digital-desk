// Is the desk able to work? 200 { ok: true } only when the database answers and, off Vercel, the data folder takes a
// write (on Vercel there is no data folder: files live in the bucket). Says nothing else about the machine.
import { unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { DATA_DIR, get } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const answer = (ok: boolean) =>
  Response.json({ ok }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } })

export async function GET() {
  try {
    const row = await get<{ one: number }>('SELECT 1 AS one')
    if (Number(row?.one) !== 1) return answer(false)
    if (!process.env.VERCEL) {
      const probe = join(DATA_DIR, `.health-${randomBytes(6).toString('hex')}`)
      writeFileSync(probe, 'ok')
      unlinkSync(probe)
    }
    return answer(true)
  } catch {
    return answer(false)
  }
}

export async function HEAD() {
  const res = await GET()
  return new Response(null, { status: res.status, headers: { 'Cache-Control': 'no-store' } })
}
