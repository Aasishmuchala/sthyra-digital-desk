// The count tiles and "Needs attention", as design/project/Main.dc.html draws them. Server component.
//   <Counts tiles={[['Active projects', 6, false, '1 not started yet'], ['Delayed', 2, true]]} />
//   <Attention rows={d.attention.rows} />
import Link from 'next/link'
import type { ReactNode } from 'react'
import type { AttentionRow } from '@/lib/dashboard'
import { CATEGORIES_LABEL, DELIVERABLE_STATES_LABEL } from '@/lib/domain'
import { dayOf, fmtShort, two } from '@/lib/format'
import { BlockedChip, DelayedChip, OutOfScopeChip } from '@/components/ui/Chips'
import { Empty } from '@/components/ui/Empty'
import { nextStep } from './words'
import s from './dashboard.module.css'

/** [label, count, late?, note?]: a late tile is red only while it counts something; a note is a quiet line under the label. */
export function Counts({ tiles }: { tiles: [string, number, boolean, ReactNode?][] }) {
  return (
    <div className="counts">
      {tiles.map(([label, n, late, note]) => (
        <div key={label} className={late && n > 0 ? 'count risk' : 'count'}>
          <b>{two(n)}</b>
          <span>{label}</span>
          {note ? <p className={s.note}>{note}</p> : null}
        </div>
      ))}
    </div>
  )
}

/** Where a row's name links: the Workstream's section, or the Deliverable's history inside it. */
function hrefOf(r: AttentionRow): string {
  const ws = `#ws-${r.category}`
  return r.kind === 'workstream_delayed' || r.kind === 'workstream_blocked'
    ? `/projects/${r.project_code}${ws}`
    : `/projects/${r.project_code}?d=${r.id}${ws}`
}

function What({ r }: { r: AttentionRow }) {
  const workstream = r.kind === 'workstream_delayed' || r.kind === 'workstream_blocked'
  return (
    <>
      <Link href={hrefOf(r)}><b>{workstream ? CATEGORIES_LABEL[r.category] : r.name}</b></Link>
      <span className="sub">
        {workstream
          ? r.stage_name ? `Workstream · stage ${r.stage_name}` : 'Workstream'
          : r.state ? `Deliverable · ${DELIVERABLE_STATES_LABEL[r.state]}` : 'Deliverable'}
      </span>
    </>
  )
}

function Why({ r }: { r: AttentionRow }) {
  if (r.kind === 'workstream_blocked') {
    const since = r.blocked_at ? `since ${fmtShort(dayOf(r.blocked_at))}` : ''
    return <><BlockedChip /><span className="sub">{[r.blocked_reason, since].filter(Boolean).join(' ')}</span></>
  }
  if (r.kind === 'out_of_scope') {
    return <><OutOfScopeChip /><span className="sub">Revision round {r.rounds_used}, {r.rounds_agreed} agreed</span></>
  }
  const when = r.was_due_on ? (r.milestone_name ? `${r.milestone_name} was ${fmtShort(r.was_due_on)}` : `Was due ${fmtShort(r.was_due_on)}`) : ''
  return <><DelayedChip days={r.days_late} />{when ? <span className="sub">{when}</span> : null}</>
}

export function Attention({ rows }: { rows: AttentionRow[] }) {
  return (
    <section className="panel" style={{ marginTop: 36 }} aria-labelledby="attn">
      <div className="panel-head">
        <h2 className="h2" id="attn">Needs attention</h2>
        <p className="small">Late, stuck, or past the agreed revision rounds.</p>
      </div>
      {rows.length === 0 ? (
        <Empty>Nothing is late, blocked or out of scope.</Empty>
      ) : (
        <div className="scroll">
          <table className="tbl" style={{ minWidth: 980 }}>
            <thead>
              <tr><th scope="col">What</th><th scope="col">Client and project</th><th scope="col">Why it is here</th><th scope="col">Owner</th><th scope="col">Next step</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.kind}-${r.id}`}>
                  <td><What r={r} /></td>
                  <td>{r.client_name}<span className="sub">{r.project_name} · <span className="code">{r.project_code}</span></span></td>
                  <td><Why r={r} /></td>
                  <td>{r.owner_name ?? ''}</td>
                  <td>{nextStep(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
