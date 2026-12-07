// The Workstreams of a Project, one section each, as a plain list for now (T33 replaces it with the full sections of
// design/project/Project.dc.html). Each section has id="ws-<category>" so /projects/SD-26-011#ws-website lands on it.
// No controls. Server component; plain data in: the `workstreams` of projectPage.
//   <Workstreams workstreams={page.workstreams} />
import type { ProjectPageWorkstream } from '@/lib/projects'
import { CATEGORIES_LABEL } from '@/lib/domain'
import { dayOf, fmtShort } from '@/lib/format'
import { BlockedChip, DelayedChip, KindChip, OutOfScopeChip, RetainerStatusChip } from '@/components/ui/Chips'
import { Empty } from '@/components/ui/Empty'
import { Progress } from '@/components/ui/Progress'
import { lateWhy, stageLine, wsAnchor } from '@/components/project/words'

export function Workstreams({ workstreams }: { workstreams: ProjectPageWorkstream[] }) {
  if (workstreams.length === 0) return <Empty>This project has no Workstreams yet.</Empty>
  return (
    <>
      {workstreams.map((w, i) => {
        const id = wsAnchor(w.category)
        const name = CATEGORIES_LABEL[w.category]
        const stage = stageLine(w)
        return (
          <section key={w.id} className="panel" id={id} aria-labelledby={`${id}-h`}>
            <div className="panel-head" style={{ alignItems: 'center' }}>
              <div className="row" style={{ gap: '8px 14px' }}>
                <h2 className="h2" id={`${id}-h`}><span className="idx">{String(i + 1).padStart(2, '0')}</span>{name}</h2>
                <KindChip kind={w.kind} />
                {w.retainer_status && w.retainer_status !== 'running' ? <RetainerStatusChip status={w.retainer_status} /> : null}
                {w.delayed || w.late ? <DelayedChip days={w.late?.days} /> : null}
                {w.blocked_reason ? <BlockedChip /> : null}
                {w.out_of_scope > 0 ? <OutOfScopeChip label={`${w.out_of_scope} Out of scope`} /> : null}
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px 56px', marginTop: 8 }}>
              <div>
                <span className="lbl" style={{ display: 'block' }}>{w.kind === 'retainer' ? 'Current cycle' : 'Current stage'}</span>
                <p style={{ margin: '6px 0 0' }}>{stage ? stage.replace(/^stage /, '') : <span className="small">No Stage yet</span>}</p>
              </div>
              <div style={{ flex: '1 1 200px', maxWidth: 320 }}>
                <span className="lbl" style={{ display: 'block' }}>Progress</span>
                {w.progress === null ? (
                  <p className="small" style={{ margin: '6px 0 0' }}>Repeats every month · no end date</p>
                ) : (
                  <>
                    <p style={{ margin: '6px 0 8px' }}>{w.progress}% of its Stages passed</p>
                    <Progress done={w.progress} total={100} label={`${name}: ${w.progress}% of its Stages passed`} />
                  </>
                )}
              </div>
            </div>
            {w.late ? <p className="small late" style={{ marginTop: 14 }}>{lateWhy(w.late)}</p> : null}
            {w.blocked_reason ? (
              <p className="small" style={{ marginTop: 14 }}>Blocked: {w.blocked_reason}{w.blocked_at ? `, since ${fmtShort(dayOf(w.blocked_at))}` : ''}</p>
            ) : null}
          </section>
        )
      })}
    </>
  )
}
