// The table on the Projects list (design/project/Projects.dc.html): Active Projects first, then Paused, Completed and
// Cancelled under their own heading. One line per Workstream with where it stands and what is late or Blocked on it.
// Server component; plain rows in. `values` is empty for a Member, and then the Agreed value column is left out.
import Link from 'next/link'
import type { ProjectRow } from '@/lib/projects'
import type { Value } from '@/lib/money'
import { CATEGORIES_LABEL, type ProjectStatus } from '@/lib/domain'
import { daysBetween, dayOf, fmtDate, fmtShort } from '@/lib/format'
import { BlockedChip, DelayedChip, OutOfScopeChip, ProjectStatusChip, RetainerStatusChip } from '@/components/ui/Chips'
import { Money } from '@/components/ui/Money'
import { Progress } from '@/components/ui/Progress'
import { lateWhy, stageLine } from './words'

const ORDER: Record<ProjectStatus, number> = { active: 0, paused: 1, completed: 2, cancelled: 3 }
const LINE = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 10px' } as const

/** Active first, then Paused, Completed and Cancelled; by code inside each. */
export function inListOrder(rows: ProjectRow[]): ProjectRow[] {
  return [...rows].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.code.localeCompare(b.code))
}

export function ProjectTable({ rows, values, staff, on }: { rows: ProjectRow[]; values: Map<string, Value>; staff: boolean; on: string }) {
  const money = staff && values.size > 0
  const live = rows.filter((p) => p.status === 'active')
  const rest = rows.filter((p) => p.status !== 'active')
  const cols = money ? 7 : 6
  return (
    <div className="scroll">
      <table className="tbl" style={{ minWidth: money ? 1200 : 1060 }}>
        <thead>
          <tr>
            <th scope="col">Project</th>
            <th scope="col">Project status</th>
            <th scope="col">Workstreams and Stage</th>
            <th scope="col">Manager</th>
            <th scope="col">Next milestone</th>
            <th scope="col">Deliverables approved</th>
            {money ? <th scope="col" style={{ textAlign: 'right' }}>Agreed value</th> : null}
          </tr>
        </thead>
        {live.length > 0 ? (
          <tbody>
            {live.map((p) => <Row key={p.id} p={p} value={money ? values.get(p.id) : undefined} money={money} staff={staff} on={on} />)}
          </tbody>
        ) : null}
        {rest.length > 0 ? (
          <tbody style={{ color: 'var(--ink3)' }}>
            {live.length > 0 ? (
              <tr><th scope="colgroup" colSpan={cols} style={{ paddingTop: 28 }}>Paused, completed and cancelled</th></tr>
            ) : null}
            {rest.map((p) => <Row key={p.id} p={p} value={money ? values.get(p.id) : undefined} money={money} staff={staff} on={on} quiet />)}
          </tbody>
        ) : null}
      </table>
    </div>
  )
}

function Row({ p, value, money, staff, on, quiet = false }: { p: ProjectRow; value: Value | undefined; money: boolean; staff: boolean; on: string; quiet?: boolean }) {
  return (
    <tr>
      <td style={{ width: 230 }}>
        <span className="code">{p.code}</span>
        <Link href={`/projects/${p.code}`} style={{ display: 'block', marginTop: 2, ...(quiet ? { color: 'var(--ink2)' } : {}) }}><b>{p.name}</b></Link>
        <span className="sub">{staff ? <Link href={`/clients/${p.client_id}`}>{p.client_name}</Link> : p.client_name}</span>
      </td>
      <td>
        <ProjectStatusChip status={p.status} />
        {p.status !== 'active' && p.status_changed_on ? (
          <span className="sub">{p.status === 'paused' ? `Since ${fmtShort(p.status_changed_on)}` : fmtDate(p.status_changed_on)}</span>
        ) : null}
      </td>
      <td>
        {p.workstreams.map((w, i) => {
          const stage = stageLine(w)
          return (
            <div key={w.id} style={i > 0 ? { marginTop: 8 } : undefined}>
              <div style={LINE}>
                <b>{CATEGORIES_LABEL[w.category]}</b>
                {stage ? <span>· {stage}</span> : null}
                {w.retainer_status && w.retainer_status !== 'running' ? <RetainerStatusChip status={w.retainer_status} /> : null}
                {w.late ? <DelayedChip days={w.late.days} /> : null}
                {w.blocked_reason ? <BlockedChip /> : null}
                {w.out_of_scope > 0 ? <OutOfScopeChip label={`${w.out_of_scope} Out of scope`} /> : null}
              </div>
              {w.late ? <span className="sub late">{lateWhy(w.late)}</span> : null}
              {w.blocked_reason ? (
                <span className="sub">{w.blocked_reason}{w.blocked_at ? ` since ${fmtShort(dayOf(w.blocked_at))}` : ''}</span>
              ) : null}
            </div>
          )
        })}
        {p.status_note ? <span className="sub">{p.status_note}</span> : null}
      </td>
      <td>{p.owner_name ?? <span className="small">·</span>}</td>
      <td className="num">
        {p.next_milestone ? (
          <>
            <span className={p.next_milestone.delayed ? 'late' : undefined}>{fmtShort(p.next_milestone.due_on)} · {p.next_milestone.name}</span>
            {p.next_milestone.delayed ? (
              <span className="sub late">{lateDays(daysBetween(p.next_milestone.due_on, on))}</span>
            ) : (
              <span className="sub">{CATEGORIES_LABEL[p.next_milestone.category]}</span>
            )}
          </>
        ) : (
          <span className="small">{p.status === 'paused' ? 'None while paused' : '·'}</span>
        )}
      </td>
      <td className="num" style={{ width: 150 }}>
        {p.deliverables.total > 0 ? (
          <>
            {p.deliverables.approved} of {p.deliverables.total}
            <span style={{ display: 'block', marginTop: 8 }}><Progress done={p.deliverables.approved} total={p.deliverables.total} tone="gold" label={`${p.deliverables.approved} of ${p.deliverables.total} approved`} /></span>
            {p.deliverables.cycle ? <span className="sub">This cycle</span> : null}
          </>
        ) : (
          <span className="small">{p.status === 'active' ? 'None recorded yet' : '·'}</span>
        )}
      </td>
      {money ? <td className="num" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><Money value={value} /></td> : null}
    </tr>
  )
}

const lateDays = (n: number) => `${n} ${n === 1 ? 'day' : 'days'} late`
