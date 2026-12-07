// "Progress · one Workstream per Category" on the Project page: one tile per Workstream, each a link to its section
// (#ws-<category>), and the Categories this Project does not have. A tile reads where the Workstream stands ('Concepts ·
// Stage 3 of 6', 'December cycle · Production'), the Delayed chip with what is late, and its Deliverables approved with
// a gold meter (a Retainer's: this cycle's). Server component; plain data in.
import type { ProjectPageWorkstream } from '@/lib/projects'
import { CATEGORIES, CATEGORIES_LABEL, WORKSTREAM_KINDS_LABEL } from '@/lib/domain'
import { fmtShort } from '@/lib/format'
import { BlockedChip, DelayedChip } from '@/components/ui/Chips'
import { lateWhy, stageLine, wsAnchor } from './words'

/** Per Workstream id: its place among its Stages, and its Deliverables approved of all (a Retainer's current Cycle). */
export type RollupTile = { place: string; approved: number; total: number; done_on: string | null }

function where(w: ProjectPageWorkstream, tile: RollupTile | undefined): string {
  if (w.kind === 'retainer') return stageLine(w)
  if (tile?.done_on) return `Finished ${fmtShort(tile.done_on)}`
  return [w.stage_name, tile?.place].filter(Boolean).join(' · ')
}

export function Rollup({ workstreams, tiles = {} }: { workstreams: ProjectPageWorkstream[]; tiles?: Record<string, RollupTile> }) {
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
          const tile = tiles[w.id]
          const line = where(w, tile)
          const late = w.late
          const pct = tile && tile.total > 0 ? Math.round((tile.approved / tile.total) * 100) : 0
          return (
            <a key={w.id} className="stage" href={`#${wsAnchor(w.category)}`}>
              <span className="code" style={{ color: 'var(--ink3)' }}>{String(i + 1).padStart(2, '0')} · {WORKSTREAM_KINDS_LABEL[w.kind]}</span>
              <b>{CATEGORIES_LABEL[w.category]}</b>
              {line ? <i>{line}</i> : null}
              {late || w.delayed || w.blocked_reason ? (
                <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 8px', marginTop: 10 }}>
                  {late || w.delayed ? <DelayedChip days={late?.days} /> : null}
                  {late ? <span className="small late">{late.name ?? lateWhy(late)}</span> : null}
                  {w.blocked_reason ? <BlockedChip /> : null}
                </span>
              ) : null}
              {tile && tile.total > 0 ? (
                <>
                  <span className="small" style={{ display: 'block', marginTop: 10 }}>
                    {w.kind === 'retainer'
                      ? `${tile.approved} of ${tile.total} approved this cycle`
                      : `${tile.approved} of ${tile.total} ${tile.total === 1 ? 'Deliverable' : 'Deliverables'} approved`}
                  </span>
                  <span className="meter gold" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
                </>
              ) : null}
            </a>
          )
        })}
      </div>
    </section>
  )
}
