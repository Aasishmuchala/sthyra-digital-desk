// The seven Templates as drafted in docs/templates.md, written into the `templates` tables once, when they are empty
// (lib/schema.ts). After that they are edited in Settings and this list is not read again. Filled by T23.
import type { Category, Department, WorkstreamKind } from './domain'

export type TemplateSeed = {
  category: Category
  defaultKind: WorkstreamKind
  stages: { name: string; whatHappens?: string; finishedWhen?: string }[]
  /** `stage` is a Stage's name (null: not tied to one); `due` is a due rule (lib/dates.ts, T10). */
  tasks: { stage: string | null; title: string; department?: Department; due?: string | null; firstCycleOnly?: boolean }[]
  /** `madeIn` is the name of the Stage the Deliverable is made in. */
  deliverables: { name: string; madeIn?: string | null; roundsAgreed?: number; notes?: string }[]
  /** `closes` is the name of the Stage the Milestone closes. */
  milestones: { name: string; closes?: string | null; when?: string }[]
}

export const TEMPLATES: TemplateSeed[] = []
