// Server only: the reads behind the Workstream sections of one Project page, cut down to the plain data they draw
// (./types.ts). Called from app/projects/[code]/page.tsx with the viewer; every read answers only what they may see.
// On an archived Project no Deliverable offers a state change, the tasks line is marked hidden, and next month's Cycle
// says why it is not made (as on a Project that is not Active).
//   const ws = await loadSections(user, page, { on, cycle: sp.cycle, d: sp.d, archived })
import { workstreamDetail } from '@/lib/workstreams'
import { deliverableDetail, listDeliverables, type DeliverableRow } from '@/lib/deliverables'
import { listLinks, type LinkRow } from '@/lib/links'
import { cycleToMake, cyclesOf, nextCycleMadeOn } from '@/lib/retainers'
import { listTasks } from '@/lib/tasks'
import { CATEGORIES_LABEL, PROJECT_STATUSES_LABEL } from '@/lib/domain'
import { dayOf, daysBetween } from '@/lib/format'
import type { ProjectPage } from '@/lib/projects'
import type { User } from '@/lib/types'
import { linkHost, linkTitle, stagePlace } from '@/components/project/words'
import type { CycleView, DeliverableView, LinkTarget, LinkView, SectionView } from './types'

const SETTLED = new Set(['approved', 'delivered'])

function linkView(l: LinkRow, viewer: User, where: string | null): LinkView {
  const host = linkHost(l.url)
  return { id: l.id, title: linkTitle(l.label, host), host, url: l.url, where, mine: l.added_by === viewer.id }
}

function deliverableView(d: DeliverableRow, on: string, link: DeliverableView['link'], locked: boolean): DeliverableView {
  return {
    id: d.id,
    name: d.name,
    description: d.description ?? null,
    state: d.state,
    allowed: d.archived_at || locked ? [] : d.allowed_states,
    rounds_used: d.rounds_used,
    rounds_agreed: d.rounds_agreed,
    out_of_scope: d.out_of_scope && d.state !== 'delivered',
    late_days: d.delayed && d.due_on ? daysBetween(d.due_on, on) : null,
    due_on: d.due_on,
    owner_id: d.owner_id,
    owner_name: d.owner_name,
    stage_id: d.stage_id,
    review_for: d.review_for,
    since_on: dayOf(d.state_changed_at),
    approved_on: d.approved_on,
    delivered_on: d.delivered_on,
    recurring: d.recurring === 1,
    next_task: d.next_task ? { title: d.next_task.title, due_on: d.next_task.due_on } : null,
    link,
    archived: !!d.archived_at,
  }
}

export type Loaded = {
  sections: SectionView[]
  /** The Working files panel: every live link of the Project, newest first. */
  links: LinkView[]
  /** What "Add link" may point at: each Workstream and its live Deliverables (a Retainer's current Cycle's). */
  linkTargets: LinkTarget[]
  /** Per Workstream, for the progress tiles: where it stands and its Deliverables approved (a Retainer's current Cycle). */
  tiles: Record<string, { place: string; approved: number; total: number; done_on: string | null }>
}

export async function loadSections(
  viewer: User,
  page: ProjectPage,
  opts: { on: string; cycle?: string; d?: string; archived: boolean },
): Promise<Loaded> {
  const { on } = opts
  const code = page.project.code
  const [links, tasks, history] = await Promise.all([
    listLinks(viewer, { projectId: page.project.id }),
    listTasks(viewer, { projectCode: code }, on),
    opts.d ? deliverableDetail(viewer, opts.d, on) : Promise.resolve(null),
  ])
  const names = new Map(page.workstreams.map((w) => [w.id, CATEGORIES_LABEL[w.category]]))
  // An archived Project is a record: no Deliverable state changes, no tasks to count, and no next Cycle (the nightly
  // job skips it, as it skips a Project that is not Active).
  const archived = !!page.project.archived_at
  const projectIs = archived ? 'archived' : page.project.status !== 'active' ? PROJECT_STATUSES_LABEL[page.project.status] : null

  const tiles: Loaded['tiles'] = {}
  const targets = new Map<string, LinkTarget>()
  const deliverableNames = new Map<string, string>()
  const sections = await Promise.all(
    page.workstreams.map(async (w, i): Promise<SectionView | null> => {
      const [detail, rows, cycleRows] = await Promise.all([
        workstreamDetail(viewer, w.id, on),
        listDeliverables(viewer, { workstreamId: w.id, archived: opts.archived }, on),
        w.kind === 'retainer' ? cyclesOf(viewer, w.id, on) : Promise.resolve([]),
      ])
      if (!detail) return null
      const ws = detail.workstream
      const stages = detail.stages.map((s) => ({
        id: s.id, name: s.name, skipped: s.skipped === 1, what_happens: s.what_happens ?? null, finished_when: s.finished_when ?? null,
      }))
      const live = stages.filter((s) => !s.skipped)

      const cycles: CycleView[] = cycleRows.map((c) => ({
        id: c.id,
        month: c.month,
        stage_name: c.stage_name,
        starts_on: c.starts_on,
        ends_on: c.ends_on,
        current: c.current,
        deliverables_total: c.deliverables_total,
        deliverables_delivered: c.deliverables_delivered,
      }))
      const current = cycles.find((c) => c.current) ?? null
      const viewed = (opts.cycle ? cycles.find((c) => c.month === opts.cycle) : null) ?? current
      const viewedStage = viewed ? (cycleRows.find((c) => c.id === viewed.id)?.stage_id ?? null) : null
      const inCycle = (cycleId: string | null, which: CycleView | null) =>
        !which || cycleId === which.id || (which.current && cycleId === null)

      const currentStageId = ws.kind === 'retainer' ? viewedStage : detail.currentStageId
      const at = live.findIndex((s) => s.id === currentStageId)
      const nextLive = at >= 0 ? (live[at + 1] ?? null) : (live[0] ?? null)
      let move: SectionView['move'] = null
      if (ws.kind === 'retainer') {
        // Only the current Cycle, or one made ahead of its month, moves; an earlier one is history.
        if (viewed && current && viewed.month >= current.month && nextLive) move = 'cycle'
      } else if (!ws.done_on) {
        move = nextLive ? 'next' : 'finish'
      }
      const currentStage = detail.stages.find((s) => s.id === currentStageId) ?? null

      const wsLinks = links.filter((l) => l.workstream_id === w.id && !l.deliverable_id)
      const viewRows = ws.kind === 'retainer' ? rows.filter((d) => inCycle(d.cycle_id, viewed)) : rows
      const deliverables = viewRows.map((d) => {
        const own = links.find((l) => l.deliverable_id === d.id) ?? wsLinks[0]
        const host = own ? linkHost(own.url) : ''
        return deliverableView(d, on, own ? { title: linkTitle(own.label, host), host, url: own.url } : null, archived)
      })
      const shown = deliverables.filter((d) => !d.archived)

      const tileRows = rows.filter((d) => !d.archived_at && (ws.kind !== 'retainer' || inCycle(d.cycle_id, current)))
      targets.set(w.id, { id: w.id, name: CATEGORIES_LABEL[w.category], deliverables: tileRows.map((d) => ({ id: d.id, name: d.name })) })
      for (const d of rows) deliverableNames.set(d.id, d.name)
      tiles[w.id] = {
        place: ws.kind === 'retainer' ? '' : stagePlace(stages, detail.currentStageId),
        approved: tileRows.filter((d) => SETTLED.has(d.state)).length,
        total: tileRows.length,
        done_on: ws.done_on,
      }

      const milestones = detail.milestones
        .filter((m) => ws.kind !== 'retainer' || inCycle(m.cycle_id, viewed))
        .map((m) => ({ id: m.id, name: m.name, due_on: m.due_on, done_on: m.done_on, late: !m.done_on && !!m.due_on && m.due_on < on }))

      const own = tasks.filter((t) => t.workstream_id === w.id && (ws.kind !== 'retainer' || inCycle(t.cycle_id, viewed)))
      // The Cycle the job makes next, and "Create it now" with it: this month's when it is missing, else next month's.
      const month = cycleToMake(cycles[0]?.month ?? null, on)
      const settled =
        ws.kind === 'fixed' && shown.length > 0 && shown.every((d) => SETTLED.has(d.state)) && (!!ws.done_on || (at >= 0 && at === live.length - 1))

      const h = history && history.deliverable.workstream_id === w.id ? history : null
      return {
        id: w.id,
        index: i + 1,
        category: w.category,
        kind: ws.kind,
        stages,
        currentStageId,
        currentStageName: currentStage?.name ?? null,
        since_on: ws.kind === 'fixed' ? (currentStage?.started_on ?? null) : null,
        place: ws.kind === 'fixed' ? stagePlace(stages, currentStageId) : '',
        move,
        nextStageId: move === 'cycle' || move === 'next' ? (nextLive?.id ?? null) : null,
        done_on: ws.done_on,
        blocked_reason: ws.blocked_reason,
        blocked_on: ws.blocked_at ? dayOf(ws.blocked_at) : null,
        blocked_by_name: detail.blocked_by_name,
        retainer_status: ws.retainer_status,
        retainer_ended_on: ws.retainer_ended_on,
        start_on: ws.start_on,
        due_on: ws.due_on,
        lead_id: ws.lead_id,
        late: detail.late,
        late_deliverables: shown.filter((d) => d.late_days !== null).length,
        out_of_scope: shown.filter((d) => d.out_of_scope).length,
        milestones,
        deliverables,
        tasks: {
          open: own.length,
          overdue: own.filter((t) => t.due_on && t.due_on < on).length,
          in_review: own.filter((t) => t.state === 'in_review').length,
          href: `/tasks?project=${encodeURIComponent(code)}&category=${w.category}`,
          hidden: archived,
        },
        cycles,
        viewed,
        current_cycle: current ? { id: current.id, stage_id: cycleRows.find((c) => c.id === current.id)?.stage_id ?? null } : null,
        next_cycle:
          ws.kind === 'retainer'
            ? { month, this_month: month === on.slice(0, 7), made_on: nextCycleMadeOn(on), made: cycles.some((c) => c.month === month), project_is: projectIs }
            : null,
        settled,
        history: h
          ? {
              id: h.deliverable.id,
              name: h.deliverable.name,
              description: h.deliverable.description ?? null,
              events: h.events.map((e) => ({ id: e.id, at: e.at, who: e.user_name, from: e.from_state, to: e.to_state, round: e.round, note: e.note })),
            }
          : null,
      }
    }),
  )

  const where = (l: LinkRow) =>
    [l.workstream_id ? names.get(l.workstream_id) : null, l.deliverable_id ? deliverableNames.get(l.deliverable_id) : null].filter(Boolean).join(' · ') || null
  return {
    sections: sections.filter((s): s is SectionView => s !== null),
    links: links.map((l) => linkView(l, viewer, where(l))),
    linkTargets: page.workstreams.map((w) => targets.get(w.id)).filter((t): t is LinkTarget => !!t),
    tiles,
  }
}
