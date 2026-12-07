// The words of one activity row, as every list draws them (pure: no database, usable on the server and in the browser).
//   const t = activityText(row)   // { who: 'Meera Pillai', did: 'moved the Stage', subject: 'Website', note: null, change: 'Wireframes → Design', where: 'Aranya Living · Brand and launch' }
import type { ActivityRow } from '@/lib/activity'
import { fmtShort } from '@/lib/format'

export type ActivityText = {
  who: string
  did: string
  subject: string | null
  note: string | null
  change: string | null
  where: string | null
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

function side(v: string | null): string {
  if (v === null || v === '') return 'none'
  return ISO_DAY.test(v) ? fmtShort(v) : v
}

export function activityText(row: ActivityRow): ActivityText {
  const who = row.user_name || 'Someone'
  const did = row.what ? row.what.charAt(0).toLowerCase() + row.what.slice(1) : ''
  const detail = row.detail?.trim() ? row.detail.trim() : null

  let subject: string | null = null
  let detailIsSubject = false
  if (row.subject_name) subject = row.subject_name
  else if (row.subject_type !== 'project' && detail) {
    subject = detail
    detailIsSubject = true
  }
  const note = detail && !detailIsSubject && detail.toLowerCase() !== (subject ?? '').trim().toLowerCase() ? detail : null

  let change: string | null = null
  if (row.old_value !== null || row.new_value !== null) {
    const words = row.what.toLowerCase().split(/\s+/)
    const already = row.new_value !== null && words.includes(row.new_value.toLowerCase())
    // "added a workstream: Website" has named the Website: a first value that only repeats the subject adds nothing.
    const repeats = row.old_value === null && row.new_value !== null && row.new_value.trim().toLowerCase() === (subject ?? '').trim().toLowerCase()
    if (!already && !repeats) change = `${side(row.old_value)} → ${side(row.new_value)}`
  }

  const place = [row.client_name, row.project_name].filter((s): s is string => !!s)
  return { who, did, subject, note, change, where: place.length ? place.join(' · ') : null }
}
