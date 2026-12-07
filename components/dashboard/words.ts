// The Dashboard's small wordings, worked out from the row and never invented (.router/PLAN.md, "T25 Dashboard").
// Pure: no React, no database.
//   sinceWords('2026-12-01', '2026-12-07')   // '6 days'
//   nextStep(row)                              // 'Close 6 open tasks'
import type { AttentionRow } from '@/lib/dashboard'
import { daysBetween } from '@/lib/format'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** '1 day', '3 days'. */
export const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

/** How long something has waited: 'Today', '1 day', '6 days'; '' when it is not known. */
export function sinceWords(since: string | null, on: string): string {
  if (!since) return ''
  const n = daysBetween(since, on)
  return n <= 0 ? 'Today' : days(n)
}

/** '2026-12' → 'December'. */
export const monthOnly = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] ?? month

/** '2026-12-07' → 'Monday'. */
export const weekday = (iso: string) => WEEKDAYS[new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay()] ?? ''

/** "Next step" on a Needs attention row. */
export function nextStep(r: AttentionRow): string {
  if (r.kind === 'workstream_blocked') return 'Clear what is blocking it'
  if (r.kind === 'out_of_scope') return 'Agree an extra charge with the client'
  if (r.open_tasks > 0) return `Close ${r.open_tasks} open ${r.open_tasks === 1 ? 'task' : 'tasks'}`
  return 'Finish it or set a new date'
}
