// One activity row, worded one way everywhere (the words come from activityText). Works in server and client components.
//   <ActivityLine row={row} />                    // "Meera Pillai moved the Stage: Website, Wireframes → Design", the place beneath
//   <ActivityLine row={row} where={false} />      // on a page that already names the Client and the Project
//   <ActivityWhen at={row.at} />                  // "4:12 pm" today, "Sat" within the last six days, else "28 Nov"
import type { ActivityRow } from '@/lib/activity'
import { dayOf, daysBetween, fmtShort, fmtTime, today } from '@/lib/format'
import { activityText } from './activityText'

export function ActivityLine({ row, where = true }: { row: ActivityRow; where?: boolean }) {
  const t = activityText(row)
  return (
    <>
      {t.who} {t.did}
      {t.subject ? <>: <b>{t.subject}</b></> : null}
      {t.change ? `, ${t.change}` : null}
      {t.note ? ` · ${t.note}` : null}
      {where && t.where ? (
        <>
          <br />
          <span className="sub">{t.where}</span>
        </>
      ) : null}
    </>
  )
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function ActivityWhen({ at, on = today() }: { at: string; on?: string }) {
  const day = dayOf(at)
  if (!day) return null
  const ago = daysBetween(day, on)
  if (ago === 0) return <>{fmtTime(at).split(',').pop()?.trim()}</>
  if (ago >= 1 && ago <= 6) return <>{WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}</>
  return <>{fmtShort(day)}</>
}
