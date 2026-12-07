// A Workstream's Deliverables as the mock-up's table: name (a link to its history, ?d=<id>, where its notes are shown
// whole) with its notes in two lines at most, its state (a control when
// the viewer may move it), the Revision round, who owns it (and who reviews it while in Internal review), what it waits
// for, and its working file. Admin and Manager get a quiet "Edit" per row, or "Restore" on an archived one. Server
// component; plain data in.
import Link from 'next/link'
import { DelayedChip, OutOfScopeChip } from '@/components/ui/Chips'
import { fmtShort, daysBetween } from '@/lib/format'
import { dayCount } from '@/components/project/words'
import { DeliverableState } from './DeliverableState'
import { EditDeliverable, RestoreDeliverable } from './DeliverableForms'
import type { DeliverableView, Person, StageView } from './types'
import s from './workstream.module.css'

/** What a Deliverable waits for, as the "Due or waiting" cell: the line and the one under it. */
export function waiting(d: DeliverableView, on: string): { text: string; sub: string | null; late: boolean } {
  const next = d.next_task ? `${d.next_task.title} due ${fmtShort(d.next_task.due_on)}` : null
  const days = d.since_on ? daysBetween(d.since_on, on) : null
  if (d.state === 'delivered') return { text: d.delivered_on ? `Delivered ${fmtShort(d.delivered_on)}` : 'Delivered', sub: null, late: false }
  if (d.state === 'approved') return { text: d.approved_on ? `Approved ${fmtShort(d.approved_on)}` : 'Approved', sub: null, late: false }
  if (d.state === 'with_client' && days !== null) {
    return { text: days === 0 ? 'With client since today' : `${dayCount(days)} with client`, sub: `Sent ${fmtShort(d.since_on)}`, late: false }
  }
  if (d.state === 'internal_review' && days !== null) {
    return { text: days === 0 ? 'In review since today' : `${dayCount(days)} in review`, sub: next, late: false }
  }
  if (d.state === 'changes_requested' && d.since_on) return { text: `Changes asked ${fmtShort(d.since_on)}`, sub: next, late: false }
  if (d.late_days !== null && d.due_on) return { text: `Was due ${fmtShort(d.due_on)}`, sub: next, late: true }
  if (d.due_on) return { text: `To client by ${fmtShort(d.due_on)}`, sub: next, late: false }
  if (next) return { text: next, sub: null, late: false }
  return { text: '', sub: null, late: false }
}

export function Deliverables({ label, rows, on, staff, history, stages, people, retainer }: {
  label: string
  rows: DeliverableView[]
  on: string
  staff: boolean
  /** The address of a Deliverable's history. */
  history: (id: string) => string
  stages: StageView[]
  people: Person[]
  retainer: boolean
}) {
  return (
    <div className="scroll">
      <table className="tbl" style={{ minWidth: 820 }} aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Deliverable</th>
            <th scope="col">Deliverable state</th>
            <th scope="col">Revision round</th>
            <th scope="col">Who</th>
            <th scope="col">Due or waiting</th>
            <th scope="col">Working file</th>
            {staff ? <th scope="col"><span className="sr">Change</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => {
            const w = waiting(d, on)
            const settled = d.state === 'approved' || d.state === 'delivered'
            return (
              <tr key={d.id}>
                <td>
                  <Link href={history(d.id)}><b>{d.name}</b></Link>
                  {d.description ? <span className={`sub ${s.notes}`}>{d.description}</span> : null}
                  {d.late_days !== null || d.out_of_scope || d.archived ? (
                    <span className="sub" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {d.late_days !== null ? <DelayedChip days={d.late_days} /> : null}
                      {d.out_of_scope ? <OutOfScopeChip /> : null}
                      {d.archived ? <span className="chip mute">Archived</span> : null}
                    </span>
                  ) : null}
                </td>
                <td><DeliverableState id={d.id} name={d.name} state={d.state} allowed={d.allowed} /></td>
                <td className="num">
                  {settled ? <span className="small">·</span> : <><span className="sr">Revision round </span>{d.rounds_used} of {d.rounds_agreed}</>}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {d.owner_name ?? <span className="small">Not assigned yet</span>}
                  {d.state === 'internal_review' && d.review_for ? <span className="sub">for {d.review_for}</span> : null}
                </td>
                <td className="num">
                  {w.text ? <span className={w.late ? 'late' : settled || d.archived ? 'small' : undefined}>{w.text}</span> : <span className="small">No date yet</span>}
                  {w.sub ? <span className="sub">{w.sub}</span> : null}
                </td>
                <td>
                  {d.link ? (
                    <a className="small" href={d.link.url} target="_blank" rel="noreferrer">{d.link.host ? `${d.link.host} · ` : ''}{d.link.title}</a>
                  ) : (
                    <span className="small">·</span>
                  )}
                </td>
                {staff ? (
                  <td className={s.acts}>
                    {d.archived ? (
                      <RestoreDeliverable id={d.id} name={d.name} />
                    ) : (
                      <EditDeliverable
                        id={d.id}
                        now={{ name: d.name, description: d.description, stage_id: d.stage_id, owner_id: d.owner_id, due_on: d.due_on, rounds_agreed: d.rounds_agreed, rounds_used: d.rounds_used, recurring: d.recurring }}
                        stages={stages}
                        people={people}
                        retainer={retainer}
                      />
                    )}
                  </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
