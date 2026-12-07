// How the Tasks screen words a task's dates. Pure; worked out on the server and handed to the board as text.
//   dueWords('2026-12-04', '2026-12-07')   // { text: '4 Dec · 3 days late', late: true }
//   dueWords('2026-12-07', '2026-12-07')   // { text: 'Due today', late: false }
import { daysBetween, fmtShort } from '@/lib/format'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** 'Monday', for the page's eyebrow. */
export function weekdayOf(iso: string): string {
  return WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]
}

export const daysWord = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

/** An open task's due date as the board writes it; late only when it has passed. */
export function dueWords(dueOn: string | null, on: string): { text: string; late: boolean } {
  if (!dueOn) return { text: 'No due date', late: false }
  const late = daysBetween(dueOn, on)
  if (late > 0) return { text: `${fmtShort(dueOn)} · ${daysWord(late)} late`, late: true }
  if (late === 0) return { text: 'Due today', late: false }
  return { text: `Due ${fmtShort(dueOn)}`, late: false }
}

/** '3 days late', for the panel's head; null when not late. */
export function lateWords(dueOn: string | null, on: string): string | null {
  if (!dueOn) return null
  const late = daysBetween(dueOn, on)
  return late > 0 ? `${daysWord(late)} late` : null
}
