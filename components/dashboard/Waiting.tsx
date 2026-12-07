// The first row of tiles: Deliverables With client, in Internal review, and the open Enquiries (Admin and Manager).
// Server components; every name links to its place.
//   <WithClient rows={d.deliverables.withClient} on={on} />
//   <OpenEnquiries enquiries={d.enquiries} values={values} />
import Link from 'next/link'
import type { DashDeliverable, Dashboard } from '@/lib/dashboard'
import type { Value } from '@/lib/money'
import { CATEGORIES_LABEL } from '@/lib/domain'
import { fmtShort } from '@/lib/format'
import { EnquiryStageChip } from '@/components/ui/Chips'
import { Empty } from '@/components/ui/Empty'
import { Money } from '@/components/ui/Money'
import { monthOnly, sinceWords } from './words'

const AT_RIGHT = { textAlign: 'right', whiteSpace: 'nowrap' } as const

const hrefOf = (d: DashDeliverable) => `/projects/${d.project_code}?d=${d.id}#ws-${d.category}`

/** 'December cycle', 'first review' or 'round 2 of 2'. */
function roundWords(d: DashDeliverable): string {
  if (d.cycle_month) return `${monthOnly(d.cycle_month)} cycle`
  if (d.rounds_used === 0) return 'first review'
  return `round ${d.rounds_used} of ${d.rounds_agreed}`
}

export function WithClient({ rows, on }: { rows: DashDeliverable[]; on: string }) {
  return (
    <section className="panel" aria-labelledby="withclient">
      <div className="panel-head"><h2 className="h2" id="withclient">With client</h2><span className="code">{rows.length}</span></div>
      {rows.length === 0 ? (
        <Empty>Nothing is waiting for a client.</Empty>
      ) : (
        <table className="tbl" aria-label="Deliverables waiting for the client">
          <tbody>
            {rows.map((d) => (
              <tr key={d.id}>
                <td>
                  <Link href={hrefOf(d)}><b>{d.name}</b></Link>
                  <span className="sub">{d.client_name} · {CATEGORIES_LABEL[d.category]} · {roundWords(d)}</span>
                </td>
                <td className="num" style={AT_RIGHT}>{sinceWords(d.since_on, on)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

export function InternalReview({ rows, on }: { rows: DashDeliverable[]; on: string }) {
  return (
    <section className="panel" aria-labelledby="internal">
      <div className="panel-head"><h2 className="h2" id="internal">Internal review</h2><span className="code">{rows.length}</span></div>
      {rows.length === 0 ? (
        <Empty>Nothing is waiting for internal review.</Empty>
      ) : (
        <table className="tbl" aria-label="Deliverables waiting for internal review">
          <tbody>
            {rows.map((d) => {
              const who = d.owner_name && d.review_for ? `${d.owner_name}, for ${d.review_for}` : d.owner_name ?? (d.review_for ? `For ${d.review_for}` : null)
              return (
                <tr key={d.id}>
                  <td>
                    <Link href={hrefOf(d)}><b>{d.name}</b></Link>
                    <span className="sub">{d.client_name} · {CATEGORIES_LABEL[d.category]}</span>
                    {who ? <span className="sub">{who}</span> : null}
                  </td>
                  <td className="num" style={AT_RIGHT}>{sinceWords(d.since_on, on)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <p className="small" style={{ marginTop: 16 }}>Nothing goes to a client before it passes here.</p>
    </section>
  )
}

export function OpenEnquiries({ enquiries, values }: { enquiries: NonNullable<Dashboard['enquiries']>; values: Map<string, Value> }) {
  const open = enquiries.open
  return (
    <section className="panel" aria-labelledby="enq">
      <div className="panel-head"><h2 className="h2" id="enq">Enquiries</h2><Link className="small" href="/enquiries">All {open.length} open</Link></div>
      {open.length === 0 ? (
        <Empty>No open enquiries.</Empty>
      ) : (
        <table className="tbl" aria-label="Open enquiries">
          <tbody>
            {open.map((e) => {
              const value = values.get(e.id)
              return (
                <tr key={e.id}>
                  <td>
                    <Link href={`/enquiries?e=${e.id}`}><b>{e.client_name}</b></Link>
                    {e.categories.length ? <span className="sub">{e.categories.map((c) => CATEGORIES_LABEL[c]).join(', ')}</span> : null}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <EnquiryStageChip stage={e.stage} />
                    {value && value.amount !== null ? <span className="sub num"><Money value={value} /></span> : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {enquiries.lastWon ? (
        <p className="small" style={{ marginTop: 16 }}>Last won: {enquiries.lastWon.client_name}, {fmtShort(enquiries.lastWon.decided_on)}.</p>
      ) : null}
    </section>
  )
}
