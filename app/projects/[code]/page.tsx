import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/guard'
import { can, requireProject } from '@/lib/access'
import { projectPage } from '@/lib/projects'
import { agreedValues, canSeeMoney } from '@/lib/money'
import { listContacts, listNotes } from '@/lib/clients'
import { recentActivity } from '@/lib/activity'
import { directory } from '@/lib/team'
import { CATEGORIES, CATEGORIES_LABEL, DEPARTMENTS_LABEL } from '@/lib/domain'
import { fmtDate, fmtShort, today } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { ProjectPriorityChip, ProjectStatusChip } from '@/components/ui/Chips'
import { Money } from '@/components/ui/Money'
import { Empty } from '@/components/ui/Empty'
import { ActivityLine, ActivityWhen } from '@/components/ui/ActivityLine'
import { Rollup } from '@/components/project/Rollup'
import { StatusForm } from '@/components/project/StatusForm'
import { EditProject } from '@/components/project/EditProject'
import { ValueForm } from '@/components/project/ValueForm'
import { People } from '@/components/project/People'
import { ChooseContacts } from '@/components/project/Contacts'
import { Notes } from '@/components/project/Notes'
import { ArchiveProject } from '@/components/project/ArchiveProject'
import { inWords } from '@/components/project/words'
import { Workstreams } from '@/components/workstream/Workstreams'
import { WorkingFiles } from '@/components/workstream/WorkingFiles'
import { AddWorkstream } from '@/components/workstream/AddWorkstream'
import { loadSections } from '@/components/workstream/load'

// A Project's page (design/project/Project.dc.html), from projectPage with the viewer. This is the frame: the header,
// Project status, the About facts, the brief, People, activity and notes; the Workstream sections are
// components/workstream/ (read by components/workstream/load.ts: `?d=<id>` opens a Deliverable's history, `?cycle=<month>`
// shows a Retainer's earlier Cycle, `?archived=1` lists archived Deliverables and Workstreams). Every control and the notes are for Admin and Manager; a Member sees why they
// see the Project, no values, and the Client as plain text. A Project the viewer may not see answers 404.
// An archived Project still opens, for everyone who could open it before: a line under the breadcrumb says so (with
// "Restore project" for Admin and Manager) and every control that changes something is withheld (`mayEdit`, and
// `locked` for the parts that also serve a Member: notes, Working files, the note under the sections). The
// Workstream sections read it from the Project themselves (components/workstream/load.ts).
const BLOCK = { display: 'block' } as const

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)

export default async function ProjectPage({ params, searchParams }: {
  params: Promise<{ code: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireUser()
  const { code } = await params
  const sp = await searchParams
  await requireProject(code, user)
  const on = today()
  const page = await projectPage(user, code, on)
  if (!page) notFound()
  const { project: p, client } = page
  const staff = can(user, 'project.edit')
  const archived = !!p.archived_at
  const mayEdit = staff && !archived
  const money = canSeeMoney(user)
  const value = money ? (await agreedValues(user, [p.id])).get(p.id) : undefined
  const activity = await recentActivity(user, { projectId: p.id, limit: 12 })
  const notes = staff ? await listNotes(user, { projectId: p.id }) : []
  const contactChoices = staff ? await listContacts(user, client.id) : []
  const team = staff ? await directory(user) : []
  const cycle = one(sp.cycle)
  const showArchived = staff && one(sp.archived) === '1'
  const ws = await loadSections(user, page, { on, cycle: cycle && /^\d{4}-\d{2}$/.test(cycle) ? cycle : undefined, d: one(sp.d), archived: showArchived })
  const onProject = page.members.some((m) => m.user_id === user.id)
  const taken = new Set([...page.workstreams.map((w) => w.category), ...page.archived_categories])
  const people = page.members.filter((m) => m.level !== 'client').map((m) => ({ id: m.user_id, name: m.name }))

  const n = page.workstreams.length
  const texts = ([['Brief', p.brief], ['Objectives', p.objectives], ['Scope', p.scope], ['Assumptions', p.assumptions]] as const).filter(([, t]) => t)
  const members = page.members.map((m) => ({
    user_id: m.user_id,
    name: m.name,
    about: m.job ?? (m.departments.length ? m.departments.map((d) => DEPARTMENTS_LABEL[d]).join(', ') : null),
  }))
  const choices = team
    .filter((t) => !page.members.some((m) => m.user_id === t.id))
    .map((t) => ({ id: t.id, name: t.name, about: t.job }))
  const managers = team.filter((t) => t.level === 'admin' || t.level === 'manager' || t.id === p.owner_id).map((t) => ({ id: t.id, name: t.name }))

  return (
    <>
      <DeskBar user={user} current="projects" />
      <main className="wrap">
        <nav className="small" aria-label="Breadcrumb" style={{ marginBottom: 22 }}>
          <Link href="/projects">Projects</Link> · <span aria-current="page">{p.name}</span>
        </nav>
        {archived ? (
          <div className="row" style={{ marginTop: -6, marginBottom: 22 }}>
            <p className="small">This project is archived. It is hidden from the Projects list, the calendar and everyone&apos;s tasks until it is restored.</p>
            {staff ? <ArchiveProject projectId={p.id} archived /> : null}
          </div>
        ) : null}

        <div className="split">
          <div>
            <p className="eyebrow">
              {staff ? <Link href={`/clients/${client.id}`}>{client.name}</Link> : client.name} · <span className="code">{p.code}</span>
              <ProjectPriorityChip priority={p.priority} style={{ marginLeft: 12, verticalAlign: 'middle' }} />
            </p>
            <h1 className="h1">{p.name}</h1>
            <p className="lead">
              One engagement, {inWords(n)} {n === 1 ? 'Workstream' : 'Workstreams'}. Each Category moves through its own Stages, and the project&apos;s progress is where each one stands.
            </p>
          </div>
          {mayEdit ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <StatusForm projectId={p.id} status={p.status} />
                <EditProject
                  projectId={p.id}
                  managers={managers}
                  now={{ name: p.name, priority: p.priority, owner_id: p.owner_id, start_on: p.start_on, due_on: p.due_on, brief: p.brief, objectives: p.objectives, scope: p.scope, assumptions: p.assumptions }}
                />
                {can(user, 'workstream.edit') ? <AddWorkstream projectId={p.id} choices={CATEGORIES.filter((c) => !taken.has(c))} /> : null}
              </div>
              <p className="small" style={{ maxWidth: 460 }}>Admins and Managers set the Project status by hand. It says nothing about where the work stands.</p>
            </div>
          ) : null}
        </div>

        <Rollup workstreams={page.workstreams} tiles={ws.tiles} />

        <div className="cols">
          <div className="main-col">
            <section className="panel" aria-labelledby="brief">
              <div className="panel-head"><h2 className="h2" id="brief">Brief and scope</h2></div>
              {texts.length > 0 ? (
                <dl className="facts" style={{ gridTemplateColumns: '1fr', gap: 18 }}>
                  {texts.map(([label, t]) => (
                    <div key={label}><dt>{label}</dt><dd style={{ whiteSpace: 'pre-line' }}>{t}</dd></div>
                  ))}
                </dl>
              ) : (
                <Empty>No brief written yet.</Empty>
              )}
            </section>

            <Workstreams
              code={p.code}
              sections={ws.sections}
              on={on}
              staff={mayEdit && can(user, 'workstream.edit') && can(user, 'deliverable.edit')}
              people={people}
              query={{ cycle: cycle ?? null, archived: showArchived }}
              archivedWorkstreams={page.archived_workstreams}
              locked={archived}
            />
          </div>

          <aside style={{ flex: '1 1 300px', minWidth: 0, maxWidth: 400 }} aria-label="About this project">
            <section className="panel" aria-labelledby="about">
              <div className="panel-head"><h2 className="h2" id="about">About</h2></div>
              <dl className="facts" style={{ gridTemplateColumns: '1fr', gap: 18 }}>
                <div>
                  <dt>Client</dt>
                  <dd>
                    {staff ? <Link href={`/clients/${client.id}`}>{client.name}</Link> : client.name}
                    {client.industry || client.city ? <span className="small" style={BLOCK}>{[client.industry, client.city].filter(Boolean).join(', ')}</span> : null}
                  </dd>
                </div>
                <div>
                  <dt>Project status</dt>
                  <dd>
                    <ProjectStatusChip status={p.status} />
                    {p.status_changed_on ? <span className="small" style={{ marginLeft: 10 }}>since {fmtShort(p.status_changed_on)}</span> : null}
                    {p.status_note ? <span className="small" style={{ ...BLOCK, marginTop: 6 }}>{p.status_note}</span> : null}
                  </dd>
                </div>
                <div><dt>Manager</dt><dd>{page.owner_name ?? <span className="small">No manager yet</span>}</dd></div>
                <div><dt>Started</dt><dd className="num">{p.start_on ? fmtDate(p.start_on) : <span className="small">No date yet</span>}</dd></div>
                {p.due_on ? <div><dt>Target date</dt><dd className="num">{fmtDate(p.due_on)}</dd></div> : null}
                {money ? (
                  <div>
                    <dt>Agreed value</dt>
                    <dd className="num">
                      {value && value.amount !== null ? <Money value={value} /> : <span className="small">Not set</span>}
                      <span className="small" style={BLOCK}>Admins and Managers only. Members never see values.</span>
                      {mayEdit ? <div style={{ marginTop: 8 }}><ValueForm projectId={p.id} amount={value?.amount ?? null} monthly={value?.monthly ?? false} /></div> : null}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt>Contacts</dt>
                  <dd>
                    {page.contacts.length === 0 ? <span className="small">None chosen yet</span> : null}
                    {page.contacts.map((c, i) => (
                      <span key={c.id} style={{ ...BLOCK, marginTop: i > 0 ? 6 : 0 }}>
                        {c.title ? `${c.name}, ${c.title}` : c.name}
                        {c.is_primary ? <> <span className="chip mute">Primary</span></> : null}
                      </span>
                    ))}
                    {mayEdit ? (
                      <div style={{ marginTop: 8 }}>
                        <ChooseContacts projectId={p.id} choices={contactChoices.map((c) => ({ id: c.id, name: c.name, title: c.title }))} chosen={page.contacts.map((c) => c.id)} />
                      </div>
                    ) : null}
                  </dd>
                </div>
              </dl>
              {mayEdit ? (
                <div style={{ marginTop: 22, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
                  <ArchiveProject projectId={p.id} archived={false} />
                </div>
              ) : null}
            </section>

            <section className="panel" aria-labelledby="people">
              <People projectId={p.id} members={members} choices={choices} staff={staff} canEdit={mayEdit} />
            </section>

            <WorkingFiles
              projectId={p.id}
              links={ws.links}
              canAdd={!archived && can(user, 'link.add', { onProject })}
              staff={!archived && can(user, 'link.archive', { addedByMe: false })}
              workstreams={ws.linkTargets}
              locked={archived}
            />

            <section className="panel" aria-labelledby="activity">
              <div className="panel-head"><h2 className="h2" id="activity">Recent activity</h2><span className="small">Audit log</span></div>
              {activity.length === 0 ? (
                <Empty>Nothing has changed on this project yet.</Empty>
              ) : (
                <table className="tbl" aria-label="Recent activity on this project">
                  <tbody>
                    {activity.map((row) => (
                      <tr key={row.id}>
                        <td className="code" style={{ whiteSpace: 'nowrap' }}><ActivityWhen at={row.at} on={on} /></td>
                        <td><ActivityLine row={row} where={false} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {staff ? (
              <section className="panel" aria-labelledby="notes">
                <Notes
                  projectId={p.id}
                  on={on}
                  locked={archived}
                  notes={notes.map((x) => ({ id: x.id, kind: x.kind, body: x.body, happened_on: x.happened_on, author_name: x.author_name, mine: x.author_id === user.id || user.level === 'admin' }))}
                />
              </section>
            ) : null}
          </aside>
        </div>
      </main>
    </>
  )
}
