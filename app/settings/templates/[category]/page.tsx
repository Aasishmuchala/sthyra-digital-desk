import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/guard'
import { getTemplate } from '@/lib/templates'
import { showDue } from '@/lib/duerules'
import { CATEGORIES, CATEGORIES_LABEL, type Category } from '@/lib/domain'
import type { TemplateTask } from '@/lib/types'
import { DeskBar } from '@/components/shell/Bars'
import { Kind } from '@/components/templates/Kind'
import { Stages } from '@/components/templates/Stages'
import { Tasks, type TaskItem } from '@/components/templates/Tasks'
import { Deliverables } from '@/components/templates/Deliverables'
import { Milestones } from '@/components/templates/Milestones'

// One Template, laid out as docs/templates.md lays it out: the kind, Stages, starter tasks, Deliverables, Milestones
// and, for a Retainer, the "First Cycle only" tasks. Every row is edited in place and saved by its own "Save".
export default async function TemplatePage({ params }: { params: Promise<{ category: string }> }) {
  const user = await requireUser('admin', 'manager')
  const { category: raw } = await params
  if (!(CATEGORIES as readonly string[]).includes(raw)) notFound()
  const category = raw as Category
  const view = await getTemplate(user, category)
  if (!view) notFound()
  const admin = user.level === 'admin'
  const label = CATEGORIES_LABEL[category]
  const retainer = view.default_kind === 'retainer'

  const stages = view.stages.map((s) => ({ id: s.id, name: s.name }))
  const place = new Map(view.stages.map((s, i) => [s.id, i]))
  const rank = (t: TemplateTask) => (t.stage_id && place.has(t.stage_id) ? place.get(t.stage_id)! : stages.length)
  const item = (t: TemplateTask): TaskItem => ({ id: t.id, title: t.title, stage_id: t.stage_id, department: t.department, due: showDue(t.due_rule) })
  // Tasks as the file lists them: by their Stage's place, then in the order they were written; no Stage last.
  const tasks = [...view.tasks].sort((a, b) => rank(a) - rank(b)).map(item)
  const firstCycle = view.firstCycleTasks.map(item)

  return (
    <>
      <DeskBar user={user} current={admin ? 'settings' : 'templates'} />
      <main className="wrap">
        <p className="eyebrow">
          {admin ? <Link href="/settings">Settings</Link> : 'Settings'} · <Link href="/settings/templates">Templates</Link> · {label}
        </p>
        <h1 className="h1">{label}</h1>
        <p className="lead">What every new {label} Workstream starts with.</p>
        <p className="small" style={{ marginTop: 12 }}>Changes affect new workstreams only.</p>

        <section className="panel" style={{ marginTop: 32 }} aria-labelledby="kind">
          <Kind category={category} kind={view.default_kind} />
        </section>
        <section className="panel" aria-labelledby="stages">
          <Stages category={category} stages={view.stages} retainer={retainer} />
        </section>
        <section className="panel" aria-labelledby="tasks">
          <Tasks category={category} kind={view.default_kind} tasks={tasks} stages={stages} />
        </section>
        <section className="panel" aria-labelledby="deliverables">
          <Deliverables category={category} deliverables={view.deliverables} stages={stages} retainer={retainer} />
        </section>
        <section className="panel" aria-labelledby="milestones">
          <Milestones category={category} milestones={view.milestones} stages={stages} />
        </section>
        {(retainer || firstCycle.length > 0) && (
          <section className="panel" aria-labelledby="first-cycle">
            <Tasks category={category} kind={view.default_kind} tasks={firstCycle} stages={stages} firstCycle />
          </section>
        )}
      </main>
    </>
  )
}
