// Team (design/project/Team.dc.html): who is here, their Level and Departments, the Active Projects they are on or
// manage, and how much each one is carrying. `?p=<userId>` lists that person's open tasks under the table.
// Admin: "Invite person", "Edit" on a row, and the Pending invites panel with "Resend" and "Cancel invite". A Manager
// sees everyone's numbers but none of those. A Member sees the directory without the number columns, and only their
// own numbers (under their name) and tasks.
import { requireUser } from '@/lib/guard'
import { directory, workload, type Person, type Workload } from '@/lib/team'
import { listTasks, type TaskRow } from '@/lib/tasks'
import { DEPARTMENTS_LABEL, LEVELS_LABEL, type Level } from '@/lib/domain'
import { fmtDate, fmtShort, today, two } from '@/lib/format'
import { weekday } from '@/components/dashboard/words'
import { DeskBar } from '@/components/shell/Bars'
import { PageHead } from '@/components/ui/PageHead'
import { Empty } from '@/components/ui/Empty'
import { InvitePerson } from '@/components/team/InvitePerson'
import { InviteControls } from '@/components/team/InviteControls'
import { PeopleTable } from '@/components/team/PeopleTable'
import { OpenTasks } from '@/components/team/OpenTasks'
import s from '@/components/team/team.module.css'

const RANK: Record<Level, number> = { admin: 0, manager: 1, member: 2, client: 3 }

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ p?: string | string[] }> }) {
  const user = await requireUser()
  const sp = await searchParams
  const on = today()
  const isAdmin = user.level === 'admin'
  const staff = isAdmin || user.level === 'manager'

  const everyone = await directory(user)
  // An Admin or a Manager gets everyone's workload; a Member only their own.
  const loads = new Map<string, Workload>((await workload(user, undefined, on)).map((w) => [w.user.id, w]))
  const mayOpen = (id: string) => staff || id === user.id

  const open = (p: Person) => loads.get(p.id)?.open ?? 0
  const listed = everyone
    .filter((p) => !p.pending)
    .sort((a, b) => RANK[a.level] - RANK[b.level] || (staff ? open(b) - open(a) : 0) || a.name.localeCompare(b.name))
  const invites = everyone.filter((p) => p.pending)

  const asked = typeof sp.p === 'string' ? sp.p : null
  const chosen = asked && mayOpen(asked) ? listed.find((p) => p.id === asked) ?? null : null
  const tasks: TaskRow[] | null = chosen ? await listTasks(user, { who: chosen.id }, on) : null

  const totals = staff
    ? [...loads.values()].reduce((t, w) => ({ open: t.open + w.open, dueThisWeek: t.dueThisWeek + w.dueThisWeek, overdue: t.overdue + w.overdue }), { open: 0, dueThisWeek: 0, overdue: 0 })
    : null
  const count = (level: Level) => listed.filter((p) => p.level === level).length

  return (
    <>
      <DeskBar user={user} current="team" />
      <main className="wrap">
        <PageHead
          eyebrow={`Sthyra Digital · ${weekday(on)} ${fmtDate(on)}`}
          title="Team"
          lead="Who is here, what each person can see, and how much each one is carrying."
        >
          {isAdmin ? <InvitePerson /> : null}
        </PageHead>

        <div className="counts">
          <div className="count"><b>{two(listed.length)}</b><span>People</span></div>
          <div className="count"><b>{two(count('admin'))}</b><span>Admin</span></div>
          <div className="count"><b>{two(count('manager'))}</b><span>Managers</span></div>
          <div className="count"><b>{two(count('member'))}</b><span>Members</span></div>
          <div className="count"><b>{two(invites.length)}</b><span>Invite pending</span></div>
        </div>

        <section className="panel" style={{ marginTop: 36 }} aria-labelledby="people">
          <div className="panel-head">
            <h2 className="h2" id="people">People</h2>
            <p className="small">
              {staff
                ? 'Admin and Managers first, then Members by open tasks.'
                : 'Admin and Managers first, then Members by name. You see your own tasks and due dates, not other people’s.'}
            </p>
          </div>
          <PeopleTable people={listed} loads={loads} chosenId={chosen?.id ?? null} mayOpen={mayOpen} admin={isAdmin} counts={staff} totals={totals} />
          <p className="small" style={{ marginTop: 16 }}>Workload is open tasks and due dates, not hours. There is no time tracking.</p>
        </section>

        {chosen && tasks ? <OpenTasks name={chosen.name} email={chosen.email} phone={chosen.phone} whoParam={chosen.id === user.id ? 'me' : chosen.id} tasks={tasks} on={on} /> : null}

        <div className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))' }}>
          {isAdmin ? (
            <section className="panel" aria-labelledby="invites">
              <div className="panel-head"><h2 className="h2" id="invites">Pending invites</h2><span className="code">{invites.length}</span></div>
              {invites.length === 0 ? (
                <Empty>No invites waiting.</Empty>
              ) : (
                <table className="tbl" aria-label="Invites not yet accepted">
                  <tbody>
                    {invites.map((p) => (
                      <tr key={p.id} className={s.invite}>
                        <td>
                          <b>{p.name}</b> <span className="chip mute" style={{ marginLeft: 6 }}>Pending invite</span>
                          <span className="sub">
                            {LEVELS_LABEL[p.level]}
                            {p.departments.length ? ` · ${p.departments.map((d) => DEPARTMENTS_LABEL[d]).join(', ')}` : ''}
                          </span>
                          <span className="sub">{p.invited_on ? `Invite sent ${fmtShort(p.invited_on)} · not yet accepted` : 'Not yet accepted'}</span>
                        </td>
                        <td className={s.inviteActions}><InviteControls id={p.id} name={p.name} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="small" style={{ marginTop: 16 }}>Login is email and password. The invite link sets the password.</p>
            </section>
          ) : null}

          <section className="panel" aria-labelledby="levels">
            <div className="panel-head"><h2 className="h2" id="levels">What each level sees</h2></div>
            <dl className="facts" style={{ gridTemplateColumns: '1fr', gap: 18 }}>
              <div><dt>Admin</dt><dd>Everything a Manager sees, plus settings, users and company-wide figures.</dd></div>
              <div><dt>Manager</dt><dd>Every client and project, with their values. Creates clients, enquiries, projects and templates, as an Admin can.</dd></div>
              <div><dt>Member</dt><dd>Only the projects they are on, and never any money. Changes their own tasks and the deliverables they work on.</dd></div>
            </dl>
            <p className="small" style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--line)' }}>Departments (Creative, Marketing, Development) are labels only. They grant no access, and one person may carry several.</p>
            <p className="small" style={{ marginTop: 8 }}>A freelancer is a Member on the one project they work on.</p>
          </section>
        </div>
      </main>
    </>
  )
}
