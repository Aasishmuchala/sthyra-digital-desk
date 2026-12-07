// "Progress · one Workstream per Category" on the Project page: one tile per Workstream, each a link to its section
// (#ws-<category>), and the Categories this Project does not have. Server component; plain data in.
import type { ProjectPageWorkstream } from '@/lib/projects'
import { CATEGORIES, CATEGORIES_LABEL, WORKSTREAM_KINDS_LABEL } from '@/lib/domain'
import { BlockedChip, DelayedChip } from '@/components/ui/Chips'
import { stageLine, wsAnchor } from './words'

export function Rollup({ workstreams }: { workstreams: ProjectPageWorkstream[] }) {
  if (workstreams.length === 0) return null
  const missing = CATEGORIES.filter((c) => !workstreams.some((w) => w.category === c))
  return (
    <section aria-labelledby="rollup" style={{ marginTop: 36 }}>
      <div className="split" style={{ alignItems: 'baseline' }}>
        <h2 className="lbl" id="rollup" style={{ margin: 0 }}>Progress · one Workstream per Category</h2>
        {missing.length > 0 ? <p className="small">Not on this project: {missing.map((c) => CATEGORIES_LABEL[c]).join(', ')}.</p> : null}
      </div>
      <div className="stages" style={{ marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        {workstreams.map((w, i) => {
          const stage = stageLine(w)
          return (
            <a key={w.id} className="stage" href={`#${wsAnchor(w.category)}`}>
              <span className="code" style={{ color: 'var(--ink3)' }}>{String(i + 1).padStart(2, '0')} · {WORKSTREAM_KINDS_LABEL[w.kind]}</span>
              <b>{CATEGORIES_LABEL[w.category]}</b>
              {stage ? <i>{stage.replace(/^stage /, '')}</i> : null}
              {w.delayed || w.late || w.blocked_reason ? (
                <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 8px', marginTop: 10 }}>
                  {w.delayed || w.late ? <DelayedChip days={w.late?.days} /> : null}
                  {w.blocked_reason ? <BlockedChip /> : null}
                </span>
              ) : null}
              {w.progress !== null ? (
                <span className="meter" aria-hidden="true"><span style={{ width: `${w.progress}%` }} /></span>
              ) : null}
            </a>
          )
        })}
      </div>
    </section>
  )
}
