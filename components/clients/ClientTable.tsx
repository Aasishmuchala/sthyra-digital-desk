// The Clients list's table (design/project/Clients.dc.html): one <tbody> per Client status (Active, Prospect, Past),
// each row with the Client, its primary Contact, its Projects and open Enquiries, who looks after it and its last
// change. The archived list adds "Restore client" on each row. Server component: the page passes what lib/ answered.
//   <ClientTable groups={[['active', rows]]} projects={byClient} enquiries={openByClient} values={values} last={last} />
import type { ReactNode } from 'react'
import Link from 'next/link'
import type { ActivityRow } from '@/lib/activity'
import type { ClientRow } from '@/lib/clients'
import type { EnquiryRow } from '@/lib/enquiries'
import type { Value } from '@/lib/money'
import type { ProjectRow } from '@/lib/projects'
import { CATEGORIES_LABEL, CLIENT_STATUSES_LABEL, type ClientStatus } from '@/lib/domain'
import { dayOf, fmtShort } from '@/lib/format'
import { ActivityLine, ActivityWhen } from '@/components/ui/ActivityLine'
import { BlockedChip, DelayedChip, EnquiryStageChip, OutOfScopeChip, ProjectStatusChip } from '@/components/ui/Chips'
import { Money } from '@/components/ui/Money'
import { ArchiveClient } from './ArchiveClient'
import { lateText, statusSince, wsLine } from './words'
import s from './clients.module.css'

const GROUP_WORDS: Record<ClientStatus, string> = {
  active: 'a Project is under way',
  prospect: 'no Project yet',
  past: 'every Project finished',
}

type Props = {
  groups: [ClientStatus, ClientRow[]][]
  projects: Map<string, ProjectRow[]>
  enquiries: Map<string, EnquiryRow[]>
  values: Map<string, Value>
  last: Map<string, ActivityRow>
  archived: boolean
}

export function ClientTable({ groups, projects, enquiries, values, last, archived }: Props) {
  const cols = archived ? 6 : 5
  return (
    <div className="scroll">
      <table className="tbl" style={{ minWidth: 1120 }}>
        <thead>
          <tr>
            <th scope="col" style={{ width: '17%' }}>Client</th>
            <th scope="col" style={{ width: '14%' }}>Primary Contact</th>
            <th scope="col">Projects and open enquiries</th>
            <th scope="col" style={{ width: '10%' }}>Manager</th>
            <th scope="col" style={{ width: '22%' }}>Last change</th>
            {archived && <th scope="col"><span className="sr">Restore</span></th>}
          </tr>
        </thead>
        {groups.map(([status, rows], i) => (
          <tbody key={status}>
            <tr>
              <th scope="colgroup" colSpan={cols} style={{ paddingTop: i === 0 ? 22 : 32, color: 'var(--ink2)' }}>
                {CLIENT_STATUSES_LABEL[status]} · {rows.length} · {GROUP_WORDS[status]}
              </th>
            </tr>
            {rows.map((c) => {
              const change = last.get(c.id)
              return (
                <tr key={c.id}>
                  <td>
                    <Link href={`/clients/${c.id}`}><b>{c.name}</b></Link>
                    {(c.industry || c.city) && <span className="sub">{[c.industry, c.city].filter(Boolean).join(' · ')}</span>}
                  </td>
                  <td>
                    {c.primary_contact}
                    {c.primary_contact_title && <span className="sub">{c.primary_contact_title}</span>}
                  </td>
                  <td style={status === 'past' ? { color: 'var(--ink3)' } : undefined}>
                    <Work projects={projects.get(c.id) ?? []} enquiries={enquiries.get(c.id) ?? []} values={values} />
                  </td>
                  <td>{c.manager_name}</td>
                  <td>
                    {change && (
                      <>
                        <span className={s.last}><ActivityLine row={change} where={false} /></span>
                        <span className="sub"><ActivityWhen at={change.at} /></span>
                      </>
                    )}
                  </td>
                  {archived && <td><ArchiveClient id={c.id} archived /></td>}
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
    </div>
  )
}

/** A Client's live Projects (one line per Workstream, or a sum for more than two), its finished ones, then its open
 *  Enquiries. */
function Work({ projects, enquiries, values }: { projects: ProjectRow[]; enquiries: EnquiryRow[]; values: Map<string, Value> }) {
  const live = projects.filter((p) => p.status === 'active' || p.status === 'paused')
  const finished = projects.filter((p) => p.status === 'completed' || p.status === 'cancelled')
  const blocks: ReactNode[] = []
  for (const p of live) blocks.push(<LiveProject key={p.id} p={p} />)
  for (const p of finished) {
    if (live.length > 0) {
      blocks.push(
        <span key={p.id} className="sub">
          Also <span className="code">{p.code}</span> {p.name}, {statusSince(p.status, p.status_changed_on)}
        </span>,
      )
    } else {
      blocks.push(
        <div key={p.id}>
          <Link href={`/projects/${p.code}`}><span className="code" style={{ color: 'var(--ink3)' }}>{p.code}</span> {p.name}</Link>{' '}
          <ProjectStatusChip status={p.status} />
          <span className="sub">
            {[p.categories.map((k) => CATEGORIES_LABEL[k]).join(', '), statusSince(p.status, p.status_changed_on)].filter(Boolean).join(' · ')}
          </span>
        </div>,
      )
    }
  }
  for (const e of enquiries) {
    const value = values.get(e.id)
    const hasValue = !!value && value.amount !== null
    const cats = e.categories.map((k) => CATEGORIES_LABEL[k]).join(', ')
    blocks.push(
      <div key={e.id}>
        <Link href={`/enquiries?e=${e.id}`}>{e.title}</Link> <EnquiryStageChip stage={e.stage} />
        {(hasValue || cats) && (
          <span className="sub num">
            <Money value={value} />
            {hasValue && cats ? ' · ' : ''}
            {cats}
          </span>
        )}
        {e.source && <span className="sub">{e.source}</span>}
      </div>,
    )
  }
  return blocks.map((b, i) => (i === 0 ? b : <div key={`gap-${i}`} style={{ marginTop: 10 }}>{b}</div>))
}

function LiveProject({ p }: { p: ProjectRow }) {
  const days = Math.max(0, ...p.workstreams.map((w) => w.late?.days ?? 0))
  const late = p.delayed || days > 0
  return (
    <div>
      <Link href={`/projects/${p.code}`}><span className="code">{p.code}</span> {p.name}</Link>
      {late && <> <DelayedChip days={days || null} /></>}
      {p.blocked > 0 && <> <BlockedChip /></>}
      {p.status === 'paused' && <> <ProjectStatusChip status={p.status} /></>}
      {p.status === 'paused' && p.status_note && <span className="sub">{p.status_note}</span>}
      {p.workstreams.length > 2 ? (
        <Summed p={p} />
      ) : (
        p.workstreams.map((w) => (
          <span key={w.id} className="sub">{wsLine(w)}</span>
        ))
      )}
      {p.workstreams
        .filter((w) => w.blocked_reason)
        .map((w) => (
          <span key={`b-${w.id}`} className="sub">
            {w.blocked_reason}
            {w.blocked_at ? ` since ${fmtShort(dayOf(w.blocked_at))}` : ''}
          </span>
        ))}
    </div>
  )
}

const COUNT_WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six']

/** More than two Workstreams, summed up as the mock-up does: what is late, then '4 Workstreams · one a Retainer' with
 *  the Out of scope chip when one applies (Delayed and Blocked are already beside the Project's name). */
function Summed({ p }: { p: ProjectRow }) {
  const retainers = p.workstreams.filter((w) => w.kind === 'retainer').length
  const outOfScope = p.workstreams.reduce((n, w) => n + w.out_of_scope, 0)
  const word = COUNT_WORDS[retainers] ?? String(retainers)
  return (
    <>
      {p.workstreams.flatMap((w) => (w.late ? [<span key={`l-${w.id}`} className="sub">{lateText(w.late)}</span>] : []))}
      <span className="sub">
        {p.workstreams.length} Workstreams
        {retainers === 1 ? ' · one a Retainer' : retainers > 1 ? ` · ${word} are Retainers` : ''}
        {outOfScope > 0 ? <> <OutOfScopeChip label={`${outOfScope} Out of scope`} /></> : null}
      </span>
    </>
  )
}
