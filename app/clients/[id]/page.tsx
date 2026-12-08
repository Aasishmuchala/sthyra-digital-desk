import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/guard'
import { clientPage, listClients } from '@/lib/clients'
import { listProjects } from '@/lib/projects'
import { listEnquiries } from '@/lib/enquiries'
import { agreedValues, canSeeMoney, expectedValues } from '@/lib/money'
import { recentActivity } from '@/lib/activity'
import { directory } from '@/lib/team'
import { CATEGORIES_LABEL, PROJECT_STATUSES, PROJECT_STATUSES_LABEL } from '@/lib/domain'
import { dayOf, daysBetween, fmtDate, fmtShort, today } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { PageHead } from '@/components/ui/PageHead'
import { Empty } from '@/components/ui/Empty'
import { Money } from '@/components/ui/Money'
import { ActivityLine, ActivityWhen } from '@/components/ui/ActivityLine'
import { BlockedChip, ClientStatusChip, DelayedChip, EnquiryStageChip, OutOfScopeChip, ProjectStatusChip } from '@/components/ui/Chips'
import { EditClient } from '@/components/clients/ClientForm'
import { Contacts } from '@/components/clients/Contacts'
import { Notes } from '@/components/clients/Notes'
import { ArchiveClient } from '@/components/clients/ArchiveClient'
import { statusSince, webLink, wsDetail } from '@/components/clients/words'
import cs from '@/components/clients/clients.module.css'

// One Client's page (design/project/Client.dc.html): the facts, its Projects, its Enquiries (Lost ones kept), the
// recent activity, its Contacts and the notes log. An unknown id is a 404.

const OPEN = new Set(['new', 'discovery', 'proposal_sent'])

/** 'May 2026' for the time a Client was added. */
function monthOf(at: string): string {
  const day = dayOf(at)
  return day ? fmtDate(day).split(' ').slice(1).join(' ') : ''
}

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser('admin', 'manager')
  const { id } = await params
  const page = await clientPage(user, id)
  if (!page) notFound()
  const { client, status, contacts, notes } = page
  const on = today()
  const archived = !!client.archived_at

  const row = (await listClients(user, { archived })).find((c) => c.id === id)
  const projects = await listProjects(user, { clientId: id }, on)
  const agreed = await agreedValues(user, projects.map((p) => p.id))
  const enquiries = await listEnquiries(user, { clientId: id })
  const expected = await expectedValues(user, enquiries.map((e) => e.id))
  const activity = await recentActivity(user, { clientId: id, limit: 12 })
  const pickers = (await directory(user)).filter((p) => p.level === 'admin' || p.level === 'manager').map((p) => ({ id: p.id, name: p.name }))
  const money = canSeeMoney(user)

  const place = [client.industry, client.city].filter(Boolean).join(' · ')
  const primary = contacts.find((c) => c.is_primary)
  const projectCounts = PROJECT_STATUSES.map((s) => [s, projects.filter((p) => p.status === s).length] as const)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${PROJECT_STATUSES_LABEL[s]}`)
    .join(' · ')
  const openCount = enquiries.filter((e) => OPEN.has(e.stage)).length
  const won = enquiries.filter((e) => e.stage === 'won').length
  const lost = enquiries.filter((e) => e.stage === 'lost').length
  // What "Edit client" holds beyond the facts strip, the filled-in ones only. A website is a link only when it is a web address.
  const site = webLink(client.website)
  const details = ([
    ['Website', client.website ? (site ? <a href={site.href} target="_blank" rel="noopener noreferrer">{site.shown}</a> : client.website) : null],
    ['Legal name', client.legal_name],
    ['GSTIN', client.gstin],
    ['Billing address', client.billing_address],
    ['How they found us', client.how_found],
    ['About', client.about],
  ] as const).filter(([, v]) => v)
  const enquiryCounts = [openCount ? `${openCount} open` : 'None open', won ? `${won} Won` : '', lost ? `${lost} Lost` : ''].filter(Boolean).join(' · ')

  return (
    <>
      <DeskBar user={user} current="clients" />
      <main className="wrap">
        <nav aria-label="Breadcrumb" className="small" style={{ marginBottom: 22 }}>
          <Link href="/clients">Clients</Link> · {client.name}
        </nav>

        <PageHead
          eyebrow={['Client', place].filter(Boolean).join(' · ')}
          title={client.name}
          lead={`Who to speak to at ${client.name}, the work we are doing for them, what they have asked for, and what the team has noted.`}
        >
          <EditClient
            client={{
              id: client.id, name: client.name, legal_name: client.legal_name, website: client.website, industry: client.industry,
              city: client.city, billing_address: client.billing_address, gstin: client.gstin, how_found: client.how_found,
              about: client.about, owner_id: client.owner_id, owner_name: client.owner_name,
            }}
            managers={pickers}
          />
          {!archived && <Link className="btn solid" href={`/enquiries?new=${client.id}`}>New enquiry</Link>}
        </PageHead>
        {archived && <p className="small" style={{ marginTop: 16 }}>This client is archived. It is hidden from the Clients list until it is restored.</p>}

        <dl className="facts" style={{ padding: '22px 0', borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)', marginTop: 32 }}>
          <div>
            <dt>Client status</dt>
            <dd><ClientStatusChip status={status} /><span className="small" style={{ display: 'block', marginTop: 6 }}>Worked out from its Projects</span></dd>
          </div>
          <div><dt>Sector and city</dt><dd>{place || 'Not given'}</dd></div>
          <div><dt>Client since</dt><dd>{monthOf(client.created_at)}</dd></div>
          <div><dt>Manager</dt><dd>{row?.manager_name ?? 'Nobody named'}</dd></div>
          <div>
            <dt>Primary Contact</dt>
            <dd>
              {primary ? primary.name : 'None yet'}
              {primary?.title && <span className="small" style={{ display: 'block' }}>{primary.title}</span>}
            </dd>
          </div>
        </dl>

        <div className="cols">
          <div className="main-col">
            <section className="panel" aria-labelledby="projects">
              <div className="panel-head">
                <h2 className="h2" id="projects">Projects</h2>
                {projectCounts && <span className="small">{projectCounts}</span>}
              </div>
              {projects.length === 0 ? (
                <Empty>No projects yet. A Project starts when an Enquiry is Won.</Empty>
              ) : (
                <div className="scroll">
                  <table className="tbl" style={{ minWidth: 720 }}>
                    <thead>
                      <tr>
                        <th scope="col">Project</th>
                        <th scope="col">Workstream and stage</th>
                        <th scope="col">Next milestone</th>
                        {money && <th scope="col">Agreed value</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {projects.map((p) => {
                        const quiet = p.status === 'completed' || p.status === 'cancelled' ? { color: 'var(--ink3)' } : undefined
                        const finishedOn = quiet ? statusSince(p.status, p.status_changed_on) : null
                        const m = p.next_milestone
                        return (
                          <tr key={p.id}>
                            <td style={quiet}>
                              <Link href={`/projects/${p.code}`}><span className="code" style={quiet}>{p.code}</span> <b>{p.name}</b></Link>
                              <span className="sub"><ProjectStatusChip status={p.status} /></span>
                              <span className="sub">
                                {[p.owner_name ? `Manager ${p.owner_name}` : null, finishedOn ?? (p.start_on ? `started ${fmtDate(p.start_on)}` : null)].filter(Boolean).join(' · ')}
                              </span>
                            </td>
                            <td style={quiet}>
                              {p.workstreams.length === 0 && 'No workstreams'}
                              {p.workstreams.map((w, i) => {
                                const detail = wsDetail(w)
                                return (
                                  <div key={w.id} style={i > 0 ? { marginTop: 10 } : undefined}>
                                    <div className={cs.wsLine}>
                                      <span>
                                        <Link href={`/projects/${p.code}#ws-${w.category}`}><b>{CATEGORIES_LABEL[w.category]}</b></Link>
                                        {detail.length > 0 && ` · ${detail.join(' · ')}`}
                                      </span>
                                      {(w.late || w.blocked_reason || w.out_of_scope > 0) && (
                                        <span className={cs.wsChips}>
                                          {w.late && <DelayedChip days={w.late.days} />}
                                          {w.blocked_reason && <BlockedChip />}
                                          {w.out_of_scope > 0 && <OutOfScopeChip />}
                                        </span>
                                      )}
                                    </div>
                                    {w.blocked_reason && (
                                      <span className="sub">{w.blocked_reason}{w.blocked_at ? ` since ${fmtShort(dayOf(w.blocked_at))}` : ''}</span>
                                    )}
                                  </div>
                                )
                              })}
                            </td>
                            <td style={quiet}>
                              {m ? (
                                <>
                                  {m.name}
                                  <span className="sub">
                                    {m.delayed ? (
                                      <span className="late">{fmtShort(m.due_on)} · {lateBy(m.due_on, on)}</span>
                                    ) : (
                                      fmtShort(m.due_on)
                                    )}
                                  </span>
                                </>
                              ) : (
                                'None'
                              )}
                            </td>
                            {money && (
                              <td className="num" style={{ whiteSpace: 'nowrap', ...quiet }}>
                                <Money value={agreed.get(p.id)} />
                              </td>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="panel" aria-labelledby="enquiries">
              <div className="panel-head">
                <h2 className="h2" id="enquiries">Enquiries</h2>
                <span className="small">{enquiryCounts}</span>
              </div>
              {enquiries.length === 0 ? (
                <Empty>No enquiries yet.</Empty>
              ) : (
                <div className="scroll">
                  <table className="tbl" style={{ minWidth: 720 }}>
                    <thead>
                      <tr>
                        <th scope="col">Enquiry</th>
                        <th scope="col">Stage</th>
                        {money && <th scope="col">Expected value</th>}
                        <th scope="col">What came of it</th>
                      </tr>
                    </thead>
                    <tbody>
                      {enquiries.map((e) => {
                        const sub = [e.categories.map((k) => CATEGORIES_LABEL[k]).join(', '), e.owner_name ? `owner ${e.owner_name}` : null].filter(Boolean).join(' · ')
                        return (
                          <tr key={e.id}>
                            <td>
                              <Link href={`/enquiries?e=${e.id}`}><b>{e.title}</b></Link>
                              {sub && <span className="sub">{sub}</span>}
                            </td>
                            <td><EnquiryStageChip stage={e.stage} on={e.stage === 'won' || e.stage === 'lost' ? e.decided_on : null} /></td>
                            {money && <td className="num" style={{ whiteSpace: 'nowrap' }}><Money value={expected.get(e.id)} /></td>}
                            <td>
                              {e.stage === 'won' && e.project_code && (
                                <>Became <Link href={`/projects/${e.project_code}`}><span className="code">{e.project_code}</span> {e.project_name}</Link></>
                              )}
                              {e.stage === 'lost' && e.lost_reason && <>Reason: {e.lost_reason}</>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="small" style={{ marginTop: 16 }}>Lost enquiries stay on the client record. Members do not see values.</p>
            </section>

            <section className="panel" aria-labelledby="activity">
              <div className="panel-head">
                <h2 className="h2" id="activity">Recent activity</h2>
                <span className="small">From the audit log</span>
              </div>
              {activity.length === 0 ? (
                <Empty>No changes yet.</Empty>
              ) : (
                <div className="scroll">
                  <table className="tbl" aria-label={`Recent changes for ${client.name}`}>
                    <tbody>
                      {activity.map((a) => (
                        <tr key={a.id}>
                          <td className="code" style={{ whiteSpace: 'nowrap' }}><ActivityWhen at={a.at} on={on} /></td>
                          <td><ActivityLine row={a} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <aside style={{ flex: '1 1 360px', minWidth: 0 }}>
            <section className="panel" aria-labelledby="contacts">
              <Contacts
                clientId={client.id}
                contacts={contacts.map((c) => ({ id: c.id, name: c.name, title: c.title, organisation: c.organisation, email: c.email, phone: c.phone, is_primary: c.is_primary }))}
              />
            </section>

            {details.length > 0 && (
              <section className="panel" aria-labelledby="details">
                <div className="panel-head"><h2 className="h2" id="details">Details</h2></div>
                <dl className={cs.details}>
                  {details.map(([label, v]) => <div key={label}><dt>{label}</dt><dd>{v}</dd></div>)}
                </dl>
              </section>
            )}

            <section className="panel" aria-labelledby="notes">
              <Notes
                clientId={client.id}
                notes={notes.map((n) => ({ id: n.id, kind: n.kind, body: n.body, happened_on: n.happened_on, author_id: n.author_id, author_name: n.author_name }))}
                today={on}
                meId={user.id}
                admin={user.level === 'admin'}
              />
            </section>
          </aside>
        </div>

        <div style={{ marginTop: 28 }}>
          <ArchiveClient id={client.id} archived={archived} />
        </div>
      </main>
    </>
  )
}

/** '4 days late', '1 day late'. */
function lateBy(day: string, on: string): string {
  const n = Math.max(0, daysBetween(day, on))
  return `${n} ${n === 1 ? 'day' : 'days'} late`
}
