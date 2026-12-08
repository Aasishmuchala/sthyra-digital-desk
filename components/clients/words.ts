// How the Clients screens word a Project's Workstream line and what is late on it. Pure: usable on the server and in
// the browser.
//   wsLine(w)    // 'Website · stage QA · Website launch was 3 Dec'
//   monthName('2026-12')   // 'December'
//   webLink('https://aranya.example/')   // { href: 'https://aranya.example/', shown: 'aranya.example' }
import type { Late } from '@/lib/delayed'
import type { ProjectRowWorkstream } from '@/lib/projects'
import { CATEGORIES_LABEL, PROJECT_STATUSES_LABEL, type ProjectStatus } from '@/lib/domain'
import { fmtShort } from '@/lib/format'

/** 'December' for '2026-12'. */
export function monthName(ym: string): string {
  const d = new Date(`${ym}-01T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? ym : d.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })
}

/** 'Website launch was 3 Dec', 'Brand guidelines was due 5 Dec', 'was due 3 Dec'. */
export function lateText(l: Late): string {
  const day = fmtShort(l.was_due_on)
  if (l.what === 'milestone') return `${l.name ?? 'Milestone'} was ${day}`
  if (l.what === 'deliverable') return `${l.name ?? 'A Deliverable'} was due ${day}`
  return `was due ${day}`
}

/** The words of a Workstream after its Category: '<Month> cycle', 'stage <Stage>' or 'done <day>', what is late, Out of scope. */
export function wsDetail(w: ProjectRowWorkstream): string[] {
  const parts: string[] = []
  if (w.cycle_month) parts.push(`${monthName(w.cycle_month)} cycle`)
  if (w.done_on) parts.push(`done ${fmtShort(w.done_on)}`)
  else if (w.stage_name) parts.push(`stage ${w.stage_name}`)
  if (w.late) parts.push(lateText(w.late))
  if (w.out_of_scope > 0) parts.push(`${w.out_of_scope} Out of scope`)
  return parts
}

/** One line per Workstream: 'Website · stage QA · Website launch was 3 Dec'. */
export function wsLine(w: ProjectRowWorkstream): string {
  return [CATEGORIES_LABEL[w.category], ...wsDetail(w)].join(' · ')
}

/** 'completed 28 Aug', 'cancelled 3 Nov' (the day the status was set), or the status alone. */
export function statusSince(status: ProjectStatus, on: string | null): string {
  const word = PROJECT_STATUSES_LABEL[status].toLowerCase()
  return on ? `${word} ${fmtShort(on)}` : word
}

/** A Client's website as a link: only an http or https address with a host is one; anything else is null (shown as words). */
export function webLink(text: string | null | undefined): { href: string; shown: string } | null {
  if (!text) return null
  try {
    const u = new URL(text.trim())
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname) return null
    return { href: u.toString(), shown: `${u.host}${u.pathname === '/' ? '' : u.pathname}` }
  } catch {
    return null
  }
}
