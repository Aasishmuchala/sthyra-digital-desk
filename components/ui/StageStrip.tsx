// A Workstream's (or a Cycle's) Stages in a row, as on the Project page: numbered, those before the current one
// 'Done', the current one 'Now' (aria-current="step"), later ones quiet, and skipped ones struck through.
// Takes plain rows, so WorkstreamDetail's `stages` and `currentStageId` go straight in.
//   <StageStrip label="Branding stages" stages={ws.stages} currentId={ws.currentStageId} />
import s from './ui.module.css'

export type StripStage = { id: string; name: string; skipped?: number | boolean }

export function StageStrip({ label, stages, currentId }: { label: string; stages: StripStage[]; currentId: string | null | undefined }) {
  const at = stages.findIndex((x) => x.id === currentId)
  return (
    <ol className={`stages ${s.strip}`} aria-label={label}>
      {stages.map((x, i) => {
        const n = String(i + 1).padStart(2, '0')
        if (x.skipped) {
          return (
            <li key={x.id} className="stage">
              <span className="code">{n}</span>
              <b className={s.skipped}>{x.name}</b>
              <i>Skipped</i>
            </li>
          )
        }
        const now = i === at
        const done = at >= 0 && i < at
        return (
          <li key={x.id} className="stage" aria-current={now ? 'step' : undefined}>
            <span className="code">{n}</span>
            <b className={now || done ? undefined : s.later}>{x.name}</b>
            {now ? <i>Now</i> : done ? <i>Done</i> : null}
          </li>
        )
      })}
    </ol>
  )
}
