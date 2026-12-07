// One Workstream's section of the Project page (design/project/Project.dc.html): the Category with its kind and the
// Delayed, Blocked and Out of scope chips; the Stage strip (a Retainer's: the Cycle being viewed); its Milestones and
// open tasks; its Deliverables; for a Retainer its other Cycles, next month's and the Retainer's controls. A Fixed-scope
// one at its last Stage with every Deliverable done is drawn short, as the mock-up's first panel. Controls are drawn
// only for those who may use them (`staff`, from can() in the page). On an archived Project the tasks line reads
// "Hidden until the project is restored", and on one archived or not Active a running Retainer says next month's Cycle
// is not made, with no "Create it now". When this month's Cycle is missing (a Retainer just resumed), the line says so
// and "Create it now" makes that one. Server component; plain data in.
import Link from 'next/link'
import { CATEGORIES_LABEL } from '@/lib/domain'
import { fmtShort } from '@/lib/format'
import { BlockedChip, DelayedChip, KindChip, OutOfScopeChip, RetainerStatusChip } from '@/components/ui/Chips'
import { Empty } from '@/components/ui/Empty'
import { StageStrip } from '@/components/ui/StageStrip'
import { cycleName, wsAnchor } from '@/components/project/words'
import { DeliverableState } from './DeliverableState'
import { Deliverables, waiting } from './Deliverables'
import { History } from './History'
import { SectionActions } from './SectionActions'
import { EditWorkstream, StageNotes, StagesDialog } from './WorkstreamForms'
import { AddDeliverable, EditDeliverable } from './DeliverableForms'
import { MilestoneControls } from './MilestoneControls'
import { CreateCycleNow, RetainerActions } from './RetainerActions'
import type { Person, SectionView } from './types'
import s from './workstream.module.css'

/** Addresses on this page that keep the other parameters (the Cycle viewed, "Show archived"). */
export type Hrefs = { history: (id: string) => string; cycle: (month: string | null) => string; close: string }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function headLine(w: SectionView, on: string): string {
  if (w.kind === 'retainer') {
    if (w.retainer_status === 'ended') return w.retainer_ended_on ? `Ended ${fmtShort(w.retainer_ended_on)} · no new cycles` : 'Ended · no new cycles'
    if (w.retainer_status === 'paused') return 'Paused · no new cycles are made'
    return 'Repeats every month · no end date'
  }
  if (w.done_on) return `Finished ${fmtShort(w.done_on)}`
  if (!w.currentStageName) return ''
  const since = w.since_on ? (w.since_on === on ? ' since today' : ` since ${fmtShort(w.since_on)}`) : ''
  return `Stage ${w.currentStageName}${since}`
}

function Chips({ w }: { w: SectionView }) {
  const lateLabel = w.late && w.late.what === 'deliverable' && w.late_deliverables > 0 ? `${plural(w.late_deliverables, 'Deliverable', 'Deliverables')} delayed` : undefined
  return (
    <>
      <KindChip kind={w.kind} />
      {w.retainer_status && w.retainer_status !== 'running' ? <RetainerStatusChip status={w.retainer_status} /> : null}
      {w.late ? <DelayedChip days={w.late.days} label={lateLabel} /> : null}
      {w.blocked_reason ? <BlockedChip /> : null}
      {w.out_of_scope > 0 ? <OutOfScopeChip label={w.out_of_scope === 1 ? 'Out of scope' : `${w.out_of_scope} Out of scope`} /> : null}
    </>
  )
}

function TasksLine({ w }: { w: SectionView }) {
  const t = w.tasks
  if (t.hidden) return <span className="small">Hidden until the project is restored</span>
  if (t.open === 0) return <Link href={t.href}>No open tasks</Link>
  return (
    <Link href={t.href}>
      {plural(t.open, 'open task', 'open tasks')} · {t.overdue > 0 ? <span className="late">{t.overdue} overdue</span> : 'none overdue'}
      {t.in_review > 0 ? ` · ${t.in_review} in review` : ''}
    </Link>
  )
}

export function Section({ w, on, staff, people, hrefs }: { w: SectionView; on: string; staff: boolean; people: Person[]; hrefs: Hrefs }) {
  const anchor = wsAnchor(w.category)
  const name = CATEGORIES_LABEL[w.category]
  const idx = String(w.index).padStart(2, '0')
  const line = headLine(w, on)
  const live = w.deliverables.filter((d) => !d.archived)
  const month = w.viewed ? cycleName(w.viewed.month) : ''
  const retainer = w.kind === 'retainer'
  const viewedMonth = w.viewed?.month ?? ''
  const earlier = retainer && !!w.viewed && w.cycles.some((c) => c.current && c.month > viewedMonth)
  const currentStage = w.done_on ? null : (w.stages.find((x) => x.id === w.currentStageId) ?? null)
  const actions = staff ? (
    <SectionActions
      id={w.id}
      name={name}
      move={w.move}
      cycleId={retainer ? (w.viewed?.id ?? null) : null}
      nextStageId={w.nextStageId}
      finished={!!w.done_on}
      blocked={!!w.blocked_reason}
      retainer={retainer}
    />
  ) : null
  const foot = staff ? (
    <>
      <StagesDialog
        id={w.id}
        name={name}
        stages={w.stages}
        currentId={retainer ? (w.current_cycle?.stage_id ?? null) : w.currentStageId}
        makeCurrent={retainer ? (w.current_cycle ? { cycleId: w.current_cycle.id } : null) : w.done_on ? null : { cycleId: null }}
      />
      <EditWorkstream id={w.id} name={name} retainer={retainer} now={{ lead_id: w.lead_id, start_on: w.start_on, due_on: w.due_on }} people={people} />
    </>
  ) : null
  const blocked = w.blocked_reason ? (
    <p className={`small ${s.under}`}>
      Blocked{w.blocked_on ? ` since ${fmtShort(w.blocked_on)}` : ''}{w.blocked_by_name ? ` by ${w.blocked_by_name}` : ''}: <span style={{ color: 'var(--ink)' }}>{w.blocked_reason}</span>
    </p>
  ) : null
  const history = w.history ? <History history={w.history} on={on} closeHref={hrefs.close} /> : null

  if (w.settled) {
    return (
      <section className="panel" id={anchor} aria-labelledby={`${anchor}-h`} style={{ padding: '20px 28px' }}>
        <div className="split" style={{ alignItems: 'center' }}>
          <div className="row" style={{ gap: '8px 14px' }}>
            <h2 className="h2" id={`${anchor}-h`}><span className="idx">{idx}</span>{name}</h2>
            <Chips w={w} />
            <span className="small">{line ? `${line} · ` : ''}every Deliverable done</span>
          </div>
          <span className="small"><TasksLine w={w} /></span>
        </div>
        {blocked}
        <ol className={`stages ${s.slim}`} aria-label={`${name} stages`}>
          {w.stages.map((x) => (
            <li key={x.id} className="stage" aria-current={x.id === w.currentStageId ? 'step' : undefined}>
              <b style={x.skipped ? { textDecoration: 'line-through' } : undefined}>{x.name}</b>
            </li>
          ))}
        </ol>
        {w.deliverables.map((d) => {
          const when = waiting(d, on)
          return (
            <div key={d.id} className={s.line}>
              <Link href={hrefs.history(d.id)}><b>{d.name}</b></Link>
              <DeliverableState id={d.id} name={d.name} state={d.state} allowed={d.allowed} />
              <span className="small">{[when.text.replace(/^(Approved|Delivered) /, ''), d.owner_name].filter(Boolean).join(' · ')}</span>
              {staff && !d.archived ? (
                <EditDeliverable
                  id={d.id}
                  now={{ name: d.name, description: d.description, stage_id: d.stage_id, owner_id: d.owner_id, due_on: d.due_on, rounds_agreed: d.rounds_agreed, rounds_used: d.rounds_used, recurring: d.recurring }}
                  stages={w.stages}
                  people={people}
                  retainer={false}
                />
              ) : null}
              {d.link ? (
                <a className={`small ${s.right}`} href={d.link.url} target="_blank" rel="noreferrer">{d.link.host ? `${d.link.host} · ` : ''}{d.link.title}</a>
              ) : null}
            </div>
          )
        })}
        {history}
        {staff ? (
          <div className={s.foot}>
            <span className={s.left}>{actions}</span>
            <AddDeliverable workstreamId={w.id} name={name} cycleId={null} stages={w.stages} people={people} retainer={false} />
            {foot}
          </div>
        ) : null}
      </section>
    )
  }

  return (
    <section className="panel" id={anchor} aria-labelledby={`${anchor}-h`}>
      <div className="panel-head" style={{ alignItems: 'center' }}>
        <div className="row" style={{ gap: '8px 14px' }}>
          <h2 className="h2" id={`${anchor}-h`}><span className="idx">{idx}</span>{name}</h2>
          <Chips w={w} />
          {line ? <span className="small">{line}</span> : null}
        </div>
        {actions}
      </div>
      {blocked}

      {retainer ? (
        <div className="split" style={{ alignItems: 'baseline', marginTop: 22 }}>
          <h3 className="h3">{w.viewed ? `${month} cycle` : 'No cycle yet'}</h3>
          {w.viewed ? <span className="small">{fmtShort(w.viewed.starts_on)} to {fmtShort(w.viewed.ends_on)}</span> : null}
        </div>
      ) : null}
      <StageStrip label={retainer ? `${month} cycle stages` : `${name} stages`} stages={w.stages} currentId={w.currentStageId} />
      {currentStage ? <StageNotes stage={currentStage} className={s.stageNow} /> : null}

      <div className={s.facts}>
        <div>
          <span className="lbl" style={{ display: 'block' }}>{w.milestones.length > 1 ? 'Milestones' : 'Milestone'}</span>
          {w.milestones.length === 0 ? (
            <p><span className="small">{retainer ? 'None set for this cycle' : 'None set'}</span></p>
          ) : (
            <ul>
              {w.milestones.map((m) => (
                <li key={m.id}>
                  <span className={m.done_on ? s.done : undefined}>
                    <span className={`num${m.late ? ' late' : ''}`}>{m.due_on ? fmtShort(m.due_on) : 'No date'}</span> · {m.name}
                  </span>
                  {m.done_on ? <span className="small"> · done {fmtShort(m.done_on)}</span> : null}
                  {staff ? <> <MilestoneControls id={m.id} name={m.name} due_on={m.due_on} done={!!m.done_on} /></> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <span className="lbl" style={{ display: 'block' }}>Tasks</span>
          <p><TasksLine w={w} /></p>
        </div>
      </div>

      <div className="split" style={{ alignItems: 'baseline', marginTop: 28 }}>
        <h3 className="h3">{retainer ? 'Deliverables this cycle' : 'Deliverables'}</h3>
        {staff && !earlier ? (
          <AddDeliverable workstreamId={w.id} name={name} cycleId={retainer ? (w.viewed?.id ?? null) : null} stages={w.stages} people={people} retainer={retainer} />
        ) : null}
      </div>
      {w.deliverables.length === 0 ? (
        <Empty>{retainer ? 'No Deliverables in this cycle yet.' : 'No Deliverables yet.'}</Empty>
      ) : (
        <Deliverables
          label={retainer ? `${name} deliverables, ${month} cycle` : `${name} deliverables`}
          rows={w.deliverables}
          on={on}
          staff={staff}
          history={hrefs.history}
          stages={w.stages}
          people={people}
          retainer={retainer}
        />
      )}
      {live.length === 0 && w.deliverables.length > 0 ? <p className="small" style={{ marginTop: 8 }}>Only archived Deliverables here.</p> : null}
      {history}

      {retainer ? (
        <div className={s.cycles}>
          {w.cycles
            .filter((c) => c.id !== w.viewed?.id)
            .map((c) => (
              <p key={c.id} className="small">
                <Link href={hrefs.cycle(c.current ? null : c.month)}>{cycleName(c.month)} cycle</Link>
                {c.current ? ' · the current one' : ''} · {c.stage_name ?? 'no Stage'} ·{' '}
                {c.deliverables_total === 0
                  ? 'no Deliverables'
                  : c.deliverables_delivered === c.deliverables_total
                    ? <>every Deliverable <span className="ok">Delivered</span></>
                    : `${c.deliverables_delivered} of ${c.deliverables_total} Deliverables delivered`}
              </p>
            ))}
          {w.next_cycle && !w.next_cycle.made && w.retainer_status === 'running' && w.next_cycle.project_is ? (
            <p className="small">While the project is {w.next_cycle.project_is}, the {cycleName(w.next_cycle.month)} cycle is not made.</p>
          ) : null}
          {w.next_cycle && !w.next_cycle.made && w.retainer_status === 'running' && !w.next_cycle.project_is ? (
            <p className="small">
              {w.next_cycle.this_month
                ? <>This month&apos;s {cycleName(w.next_cycle.month)} cycle has not been made yet: the nightly job makes it tonight.</>
                : <>The {cycleName(w.next_cycle.month)} cycle&apos;s tasks are created on {fmtShort(w.next_cycle.made_on)}, five days before the month starts.</>}
              {staff ? <> <CreateCycleNow id={w.id} /></> : null}
            </p>
          ) : null}
          {w.next_cycle && !w.next_cycle.made && w.retainer_status === 'paused' ? (
            <p className="small">While it is paused, the {cycleName(w.next_cycle.month)} cycle is not made.</p>
          ) : null}
          {staff && w.retainer_status && w.retainer_status !== 'ended' ? <RetainerActions id={w.id} name={name} status={w.retainer_status} /> : null}
        </div>
      ) : null}

      {staff ? <div className={s.foot}>{foot}</div> : null}
    </section>
  )
}
