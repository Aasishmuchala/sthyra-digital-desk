// Small wordings the Projects list and the Project page share. Pure.
//   cycleName('2026-12')            'December'
//   wsAnchor('social_media')        'ws-social_media'   (the id of a Workstream's section: /projects/SD-26-011#ws-social_media)
//   stageLine(line)                 'stage QA', 'December cycle · Production'
//   lateWhy(late)                   'Website launch was 3 Dec', 'Brand guidelines was due 5 Dec', 'Was due 3 Dec'
//   stagePlace(stages, currentId)   'Stage 3 of 6', 'last Stage'
//   linkHost(url) · linkTitle(label, host)   'Figma' · 'Aranya identity'
import type { Category } from '@/lib/domain'
import type { Late } from '@/lib/delayed'
import { fmtShort } from '@/lib/format'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']

/** The month of a Cycle ('YYYY-MM') by name; '' for nothing. */
export function cycleName(month: string | null | undefined): string {
  const m = month ? /^\d{4}-(\d{2})/.exec(month) : null
  return m ? (MONTHS[Number(m[1]) - 1] ?? '') : ''
}

/** 'four' for 4, up to nine; digits after that. */
export function inWords(n: number): string {
  return NUMBERS[n] ?? String(n)
}

/** The Category key as it is, because every other screen and read links to `#ws-${category}`. */
export function wsAnchor(category: Category): string {
  return `ws-${category}`
}

/** Where a Workstream's line stands: a Retainer's current Cycle and its Stage, else its Stage. */
export function stageLine(w: { kind: string; stage_name: string | null; cycle_month: string | null }): string {
  if (w.kind === 'retainer') {
    const month = cycleName(w.cycle_month)
    return [month ? `${month} cycle` : '', w.stage_name ?? ''].filter(Boolean).join(' · ')
  }
  return w.stage_name ? `stage ${w.stage_name}` : ''
}

/** Where the current Stage sits among the live ones (skipped Stages do not count): 'Stage 3 of 6', 'last Stage';
 *  '' when there is no current Stage. */
export function stagePlace(stages: { id: string; skipped?: number | boolean }[], currentId: string | null | undefined): string {
  const live = stages.filter((s) => !s.skipped)
  const at = live.findIndex((s) => s.id === currentId)
  if (at < 0) return ''
  return at === live.length - 1 ? 'last Stage' : `Stage ${at + 1} of ${live.length}`
}

/** '1 day', '6 days'. */
export function dayCount(n: number): string {
  return `${n} ${n === 1 ? 'day' : 'days'}`
}

const HOSTS: [RegExp, string][] = [
  [/(^|\.)figma\.com$/, 'Figma'],
  [/^(drive|docs)\.google\.com$/, 'Google Drive'],
  [/(^|\.)adobe\.com$/, 'Adobe'],
  [/(^|\.)dropbox\.com$/, 'Dropbox'],
]

/** Where a link points, read from its address: 'Figma', 'Google Drive', else the host without 'www.'. */
export function linkHost(url: string): string {
  let host = ''
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
  return HOSTS.find(([re]) => re.test(host))?.[1] ?? host.replace(/^www\./, '')
}

/** A link's label without a leading '<host>: ' that only repeats where it points ('Figma: Aranya identity' → 'Aranya identity'). */
export function linkTitle(label: string, host: string): string {
  const prefix = `${host}:`
  return host && label.toLowerCase().startsWith(prefix.toLowerCase()) && label.length > prefix.length ? label.slice(prefix.length).trim() : label
}

/** Why a line is late, from `late`. */
export function lateWhy(late: Late): string {
  const day = fmtShort(late.was_due_on)
  if (late.what === 'milestone' && late.name) return `${late.name} was ${day}`
  if (late.what === 'deliverable' && late.name) return `${late.name} was due ${day}`
  return `Was due ${day}`
}
