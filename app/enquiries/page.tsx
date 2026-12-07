// Enquiries (design/project/Enquiries.dc.html): the count tiles, the board by Stage, and the chosen Enquiry's panel.
//   /enquiries?e=<id>        opens that Enquiry's panel under the board
//   /enquiries?new=1         opens "New enquiry"; ?new=<clientId> opens it with that Client chosen
//   /enquiries?archived=1    adds "Archived enquiries" under the board (the board and the counts never show them)
// Won and Lost count, and show, the Enquiries decided since the first day of this calendar quarter. The open-value
// tiles are the company's pipeline, which only the Admin is answered.
import Link from 'next/link'
import { requireUser } from '@/lib/guard'
import { enquiryDetail, listEnquiries } from '@/lib/enquiries'
import { listClients, listContacts, listNotes } from '@/lib/clients'
import { canSeeMoney, expectedValues, pipelineTotals } from '@/lib/money'
import { listTemplates } from '@/lib/templates'
import { directory } from '@/lib/team'
import { fmtDate, fmtShort, today, two } from '@/lib/format'
import { weekday } from '@/components/dashboard/words'
import type { Category, WorkstreamKind } from '@/lib/domain'
import { DeskBar } from '@/components/shell/Bars'
import { PageHead } from '@/components/ui/PageHead'
import { Dialog } from '@/components/ui/Dialog'
import { Money } from '@/components/ui/Money'
import { Empty } from '@/components/ui/Empty'
import { EnquiryStageChip } from '@/components/ui/Chips'
import { Board } from '@/components/enquiries/Board'
import { Panel } from '@/components/enquiries/Panel'
import { EnquiryForm } from '@/components/enquiries/EnquiryForm'
import { ArchiveEnquiry } from '@/components/enquiries/ArchiveEnquiry'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

type Search = { e?: string | string[]; new?: string | string[]; archived?: string | string[] }
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

export default async function EnquiriesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser('admin', 'manager')
  const sp = await searchParams
  const day = today()
  const year = Number(day.slice(0, 4))
  const quarterMonth = Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3
  const since = `${year}-${two(quarterMonth + 1)}-01`
  const sinceMonth = MONTHS[quarterMonth]

  const all = await listEnquiries(user)
  const isOpen = (s: string) => s === 'new' || s === 'discovery' || s === 'proposal_sent'
  // Open ones oldest first; Won and Lost from this quarter, the latest decided first.
  const open = all.filter((e) => isOpen(e.stage)).sort((a, b) => a.received_on.localeCompare(b.received_on) || a.id.localeCompare(b.id))
  const decided = all
    .filter((e) => !isOpen(e.stage) && !!e.decided_on && e.decided_on >= since)
    .sort((a, b) => (b.decided_on ?? '').localeCompare(a.decided_on ?? '') || a.id.localeCompare(b.id))
  const shown = [...open, ...decided]
  const wonCount = decided.filter((e) => e.stage === 'won').length
  const lostCount = decided.filter((e) => e.stage === 'lost').length

  const showArchived = one(sp.archived) === '1'
  const archivedRows = showArchived ? await listEnquiries(user, { archived: true }) : []

  const selectedId = one(sp.e)
  const selected = selectedId ? await enquiryDetail(user, selectedId) : null
  const values = await expectedValues(user, [...new Set([...shown.map((e) => e.id), ...(selected ? [selected.id] : [])])])
  const pipeline = await pipelineTotals(user)
  const money = canSeeMoney(user)

  const clients = (await listClients(user)).map((c) => ({ id: c.id, name: c.name }))
  const contacts = (await listContacts(user)).map((c) => ({ id: c.id, client_id: c.client_id, name: c.name, title: c.title }))
  const team = await directory(user)
  const people = team.map((p) => ({ id: p.id, name: p.name }))
  const form = { clients, contacts, people, meId: user.id }

  const wanted = one(sp.new)
  const newClient = wanted && wanted !== '1' && clients.some((c) => c.id === wanted) ? wanted : null

  let panel = null
  if (selected) {
    const notes = await listNotes(user, { enquiryId: selected.id })
    const kinds: Partial<Record<Category, WorkstreamKind>> = {}
    for (const t of await listTemplates(user)) kinds[t.category] = t.default_kind
    const managers = team.filter((p) => p.level === 'admin' || p.level === 'manager').map((p) => ({ id: p.id, name: p.name }))
    const managerId = managers.some((m) => m.id === selected.owner_id) ? selected.owner_id! : user.id
    panel = (
      <Panel
        e={selected}
        value={values.get(selected.id)}
        notes={notes}
        won={{ kinds, money, managers, managerId, today: day }}
        form={form}
      />
    )
  }

  return (
    <>
      <DeskBar user={user} current="enquiries" />
      <main className="wrap">
        <PageHead
          eyebrow={`Sthyra Digital · ${weekday(day)} ${fmtDate(day)}`}
          title="Enquiries"
          lead="Requests for work that are not yet agreed. Each one ends as Won, which creates its project, or as Lost."
        >
          <Dialog title="New enquiry" trigger="New enquiry" triggerClass="btn solid" startOpen={!!wanted} closeLabel="Cancel">
            <EnquiryForm {...form} money={money} clientId={newClient} />
          </Dialog>
        </PageHead>

        <div className="counts">
          <div className="count"><b>{two(open.length)}</b><span>Open enquiries</span></div>
          {pipeline ? (
            <>
              <div className="count"><b className="num"><Money value={{ amount: pipeline.oneTime, monthly: false }} /></b><span>Open expected value · one-time</span></div>
              <div className="count"><b className="num"><Money value={{ amount: pipeline.monthly, monthly: false }} /></b><span>Open expected value · a month</span></div>
            </>
          ) : null}
          <div className="count"><b>{two(wonCount)}</b><span>Won since {sinceMonth}</span></div>
          <div className="count"><b>{two(lostCount)}</b><span>Lost since {sinceMonth}</span></div>
        </div>
        <p className="small" style={{ marginTop: 14 }}>Members do not see enquiries or values.</p>

        <div className="split" style={{ marginTop: 36 }}>
          <h2 className="h2" id="board">By stage</h2>
          <p className="small">Won and Lost show enquiries closed since {fmtShort(since)}.</p>
        </div>

        <Board rows={shown} values={values} selected={selected?.id ?? null} sinceMonth={sinceMonth} />

        <p className="small" style={{ marginTop: 20 }}>
          Nothing is deleted, only archived. Archived enquiries are hidden from this board.{' '}
          {showArchived ? <Link href="/enquiries">Hide archived</Link> : <Link href="/enquiries?archived=1">Show archived</Link>}.
        </p>

        {showArchived ? (
          <section className="panel" style={{ marginTop: 28 }} aria-labelledby="archived">
            <div className="panel-head"><h2 className="h2" id="archived">Archived enquiries</h2><span className="code">{two(archivedRows.length)}</span></div>
            {archivedRows.length === 0 ? (
              <Empty>No archived enquiries.</Empty>
            ) : (
              <div className="scroll">
                <table className="tbl" aria-label="Archived enquiries" style={{ minWidth: 640 }}>
                  <thead>
                    <tr>
                      <th scope="col">Enquiry</th>
                      <th scope="col">Client</th>
                      <th scope="col">Stage</th>
                      <th scope="col">Added</th>
                      <th scope="col"><span className="sr">Restore</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {archivedRows.map((e) => (
                      <tr key={e.id}>
                        <td><Link href={`/enquiries?archived=1&e=${e.id}#detail`}>{e.title}</Link></td>
                        <td>{e.client_name}</td>
                        <td><EnquiryStageChip stage={e.stage} on={e.decided_on} /></td>
                        <td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtShort(e.received_on)}</td>
                        <td style={{ textAlign: 'right' }}><ArchiveEnquiry id={e.id} archived /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}

        {panel}
      </main>
    </>
  )
}
