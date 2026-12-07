// A Deliverable's history (?d=<id>): its notes, whole, then its events from deliverableDetail, newest first: when, who
// moved it from what to what, the Revision round it stood at, and the note. Drawn inside its Workstream's section.
// Server component.
import Link from 'next/link'
import { DELIVERABLE_STATES_LABEL } from '@/lib/domain'
import { ActivityWhen } from '@/components/ui/ActivityLine'
import { Empty } from '@/components/ui/Empty'
import type { HistoryView } from './types'
import s from './workstream.module.css'

export function History({ history, on, closeHref }: { history: HistoryView; on: string; closeHref: string }) {
  const id = `history-${history.id}`
  return (
    <section className={s.history} aria-labelledby={id}>
      <div className="split" style={{ alignItems: 'baseline' }}>
        <h3 className="h3" id={id}>History of {history.name}</h3>
        <Link className="small" href={closeHref}>Close history</Link>
      </div>
      {history.description ? <p className={s.notesWhole} aria-label={`Notes on ${history.name}`}>{history.description}</p> : null}
      {history.events.length === 0 ? (
        <Empty>Its state has not changed yet.</Empty>
      ) : (
        <table className="tbl" aria-label={`History of ${history.name}`} style={{ marginTop: 8 }}>
          <tbody>
            {history.events.map((e) => (
              <tr key={e.id}>
                <td className="code" style={{ whiteSpace: 'nowrap', width: 1 }}><ActivityWhen at={e.at} on={on} /></td>
                <td>
                  {e.who ?? 'Someone'} moved it {e.from ? <>from {DELIVERABLE_STATES_LABEL[e.from]} </> : null}to <b>{DELIVERABLE_STATES_LABEL[e.to]}</b>
                  {e.to === 'changes_requested' && e.round ? <span className="sub">Revision round {e.round}</span> : null}
                  {e.note ? <span className="sub">{e.note}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
