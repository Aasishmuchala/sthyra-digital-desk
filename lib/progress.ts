// Progress: how far along a Workstream is, and the roll-up to its Project. Pure.
//   workstreamProgress(w, stages)   null for a Retainer; 100 once done; else the share of live Stages already passed
//   projectProgress([33, 83, null]) the rounded mean of the numbers that exist, null when there are none
import type { WorkstreamKind } from './domain'

export type ProgressWorkstream = { kind: WorkstreamKind; done_on: string | null; stage_id: string | null }
export type ProgressStage = { id: string; sort: number; skipped: number }

export function workstreamProgress(w: ProgressWorkstream, stages: ProgressStage[]): number | null {
  if (w.kind === 'retainer') return null
  if (w.done_on) return 100
  const live = stages.filter((s) => !s.skipped).sort((a, b) => a.sort - b.sort)
  const at = live.findIndex((s) => s.id === w.stage_id)
  if (live.length === 0 || at < 0) return 0
  return Math.round((100 * at) / live.length)
}

export function projectProgress(values: (number | null)[]): number | null {
  const some = values.filter((v): v is number => v !== null)
  if (some.length === 0) return null
  return Math.round(some.reduce((a, b) => a + b, 0) / some.length)
}
