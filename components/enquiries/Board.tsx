// The Enquiries board, as design/project/Enquiries.dc.html draws it: five Stage columns, a card per Enquiry with its
// Client, title, Categories, Expected value, owner and one last line. Each title opens that Enquiry's panel
// ('?e=<id>'). Won and Lost hold only the Enquiries decided since `since` (the start of this calendar quarter).
import Link from 'next/link'
import { Avatar } from '@/components/ui/Avatar'
import { EnquiryStageChip } from '@/components/ui/Chips'
import { Empty } from '@/components/ui/Empty'
import { Money } from '@/components/ui/Money'
import { CATEGORIES_LABEL, ENQUIRY_STAGES, ENQUIRY_STAGES_LABEL, type EnquiryStage } from '@/lib/domain'
import { fmtDay, fmtShort } from '@/lib/format'
import type { EnquiryRow } from '@/lib/enquiries'
import type { Value } from '@/lib/money'

const closed = (s: EnquiryStage) => s === 'won' || s === 'lost'

/** The open card's last line: its note, else when it was sent or came in. */
function lastLine(e: EnquiryRow): string {
  if (e.description) return e.description
  if (e.stage === 'proposal_sent' && e.proposal_sent_on) return `Proposal sent ${fmtShort(e.proposal_sent_on)}`
  return e.source ? `Added ${fmtDay(e.received_on)} · ${e.source}` : `Added ${fmtDay(e.received_on)}`
}

function Card({ e, value, current }: { e: EnquiryRow; value: Value | undefined; current: boolean }) {
  const lost = e.stage === 'lost'
  return (
    <div className="card" aria-current={current ? 'true' : undefined} style={lost ? { background: 'transparent' } : undefined}>
      <Link className="small" href={`/clients/${e.client_id}`}>{e.client_name}</Link>
      <Link
        className="card-open"
        href={`/enquiries?e=${e.id}#detail`}
        style={lost ? { marginTop: 4, color: 'var(--ink2)', fontWeight: 600 } : { marginTop: 4 }}
      >
        {e.title}
      </Link>
      <p className="card-meta">{e.categories.map((c) => CATEGORIES_LABEL[c]).join(', ')}</p>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className={lost ? 'num small' : 'num'}><Money value={value} /></span>
        {e.owner_name ? (
          <span className="row" style={{ marginTop: 0, gap: 8 }}>
            <Avatar name={e.owner_name} beside />
            <span className="small">{e.owner_name}</span>
          </span>
        ) : null}
      </div>
      {closed(e.stage) ? (
        <>
          <div className="row"><EnquiryStageChip stage={e.stage} on={e.decided_on} /></div>
          {e.stage === 'won' && e.project_code ? (
            <p className="card-meta">
              Became <Link href={`/projects/${e.project_code}`}><span className="code">{e.project_code}</span> {e.project_name}</Link>
            </p>
          ) : null}
          {lost && e.lost_reason ? <p className="card-meta">Reason: {e.lost_reason}</p> : null}
        </>
      ) : (
        <p className="card-meta">{lastLine(e)}</p>
      )}
    </div>
  )
}

export function Board({
  rows,
  values,
  selected,
  sinceMonth,
}: {
  /** Open Enquiries, and the Won and Lost ones already narrowed to this quarter. */
  rows: EnquiryRow[]
  values: Map<string, Value>
  selected: string | null
  /** 'October': the month this quarter began, for the Won and Lost columns' names. */
  sinceMonth: string
}) {
  return (
    <div className="board" aria-labelledby="board" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))' }}>
      {ENQUIRY_STAGES.map((stage) => {
        const lane = rows.filter((e) => e.stage === stage)
        const n = lane.length
        const label = `${ENQUIRY_STAGES_LABEL[stage]}, ${n} ${n === 1 ? 'enquiry' : 'enquiries'}${closed(stage) ? ` since ${sinceMonth}` : ''}`
        return (
          <section key={stage} className="lane" aria-label={label}>
            <div className="lane-head"><b>{ENQUIRY_STAGES_LABEL[stage]}</b><span className="code">{n}</span></div>
            {lane.map((e) => <Card key={e.id} e={e} value={values.get(e.id)} current={e.id === selected} />)}
            {n === 0 ? <Empty>No enquiries at this Stage.</Empty> : null}
          </section>
        )
      })}
    </div>
  )
}
