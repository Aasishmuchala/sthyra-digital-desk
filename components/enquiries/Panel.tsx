// One Enquiry's panel under the board ('?e=<id>'): its facts, its notes with "Add a note", and, while it is open, the
// controls that move it on or close it: "Move to <next Stage>", and in the facts a Stage select that moves it to any
// open Stage, back as well. A Won or Lost Enquiry has no move or close controls; a Won one cannot be
// edited either (the library refuses it), so its panel shows the Project it became. An Enquiry that is not Won can be
// archived from the foot of the panel; an archived one says so under its heading, offers "Restore enquiry" and nothing
// that changes it (the library refuses an edit, a move and a close on it); its notes are read, with no "Add a note".
import Link from 'next/link'
import { EnquiryStageChip } from '@/components/ui/Chips'
import { Dialog } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { Money } from '@/components/ui/Money'
import { CATEGORIES_LABEL, ENQUIRY_STAGES_LABEL, type EnquiryStage } from '@/lib/domain'
import { fmtShort, money } from '@/lib/format'
import type { EnquiryDetail } from '@/lib/enquiries'
import type { Value } from '@/lib/money'
import type { ClientNote } from '@/lib/types'
import { EnquiryForm, type Choice, type ContactPick } from './EnquiryForm'
import { MarkLost, MarkWon, MoveStage, NoteForm, type WonDefaults } from './Controls'
import { ArchiveEnquiry } from './ArchiveEnquiry'
import { StageSelect } from './StageSelect'

const NEXT: Partial<Record<EnquiryStage, EnquiryStage>> = { new: 'discovery', discovery: 'proposal_sent' }

export function Panel({
  e,
  value,
  notes,
  won,
  form,
}: {
  e: EnquiryDetail
  value: Value | undefined
  notes: (ClientNote & { author_name: string | null })[]
  won: Omit<WonDefaults, 'title' | 'categories' | 'value'>
  /** What the Edit dialog needs. */
  form: { clients: Choice[]; contacts: ContactPick[]; people: Choice[]; meId: string }
}) {
  const archived = !!e.archived_at
  const open = e.stage === 'new' || e.stage === 'discovery' || e.stage === 'proposal_sent'
  const next = NEXT[e.stage]
  const categories = e.categories.map((c) => CATEGORIES_LABEL[c]).join(', ')
  const hasValue = !!value && value.amount !== null
  return (
    <section className="panel" id="detail" style={{ marginTop: 36 }} aria-labelledby="detail-title">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Enquiry · <Link href={`/clients/${e.client_id}`}>{e.client_name}</Link></p>
          <h2 className="h2" id="detail-title" style={{ marginTop: 8 }}>{e.title}</h2>
          {archived ? (
            <div className="row" style={{ gap: 12, marginTop: 12, alignItems: 'center' }}>
              <p className="small">This enquiry is archived. It is hidden from the board until it is restored.</p>
              <ArchiveEnquiry id={e.id} archived />
            </div>
          ) : null}
        </div>
        <div className="row">
          <EnquiryStageChip stage={e.stage} on={open ? null : e.decided_on} />
          {e.stage !== 'won' && !archived ? (
            <Dialog title="Edit enquiry" trigger="Edit" triggerClass="btn sm quiet" closeLabel="Cancel">
              <EnquiryForm
                {...form}
                money={won.money}
                editing={{
                  id: e.id,
                  title: e.title,
                  description: e.description,
                  source: e.source,
                  categories: e.categories,
                  owner_id: e.owner_id,
                  contact_id: e.contact_id,
                  client_id: e.client_id,
                  value: value ?? null,
                }}
              />
            </Dialog>
          ) : null}
          {open && next && !archived ? <MoveStage id={e.id} to={next} /> : null}
        </div>
      </div>

      <dl className="facts">
        <div><dt>Client</dt><dd><Link href={`/clients/${e.client_id}`}>{e.client_name}</Link></dd></div>
        {e.contact_name ? <div><dt>Contact</dt><dd>{e.contact_title ? `${e.contact_name} · ${e.contact_title}` : e.contact_name}</dd></div> : null}
        <div><dt>Categories</dt><dd>{categories}</dd></div>
        {hasValue ? <div><dt>Expected value</dt><dd className="num"><Money value={value} /></dd></div> : null}
        {e.owner_name ? <div><dt>Owner</dt><dd>{e.owner_name}</dd></div> : null}
        <div><dt>Stage</dt><dd>{open && !archived ? <StageSelect key={e.stage} id={e.id} stage={e.stage} /> : ENQUIRY_STAGES_LABEL[e.stage]}</dd></div>
        <div><dt>Added</dt><dd>{fmtShort(e.received_on)}</dd></div>
        {e.source ? <div><dt>Source</dt><dd>{e.source}</dd></div> : null}
        {e.proposal_sent_on ? <div><dt>Proposal sent</dt><dd>{fmtShort(e.proposal_sent_on)}</dd></div> : null}
        {open && e.description ? <div><dt>Next step</dt><dd>{e.description}</dd></div> : null}
        {e.stage === 'won' && e.project_code ? (
          <div><dt>Became</dt><dd><Link href={`/projects/${e.project_code}`}><span className="code">{e.project_code}</span> {e.project_name}</Link></dd></div>
        ) : null}
        {e.stage === 'lost' && e.lost_reason ? <div><dt>Reason</dt><dd>{e.lost_reason}</dd></div> : null}
      </dl>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', gap: '28px 40px', marginTop: 32, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
        <section aria-labelledby="notes">
          <h3 className="h3" id="notes" style={{ marginTop: 18 }}>Notes</h3>
          {notes.map((n) => (
            <div key={n.id} className="note">
              <b>{n.author_name ?? 'Someone'}</b> <span className="small">· {fmtShort(n.happened_on)}</span>
              <p>{n.body}</p>
            </div>
          ))}
          {notes.length === 0 ? <Empty>No notes yet.</Empty> : null}
          {archived ? null : <NoteForm clientId={e.client_id} enquiryId={e.id} />}
        </section>

        {open && !archived ? (
          <section aria-labelledby="close">
            <h3 className="h3" id="close" style={{ marginTop: 18 }}>Close this enquiry</h3>
            <div className="note">
              <MarkWon id={e.id} defaults={{ ...won, title: e.title, categories: e.categories, value: value ?? null }} />
              <p>
                Creates the project with one workstream per category ({categories}), each started from its template.
                {hasValue ? ` The Expected value of ${money(value.amount, value.monthly)} becomes the Agreed value unless you change it.` : ''}
              </p>
            </div>
            <div className="note">
              <MarkLost id={e.id} />
              <p>Asks for a reason. The enquiry stays on {e.client_name.endsWith('s') ? `${e.client_name}'` : `${e.client_name}'s`} record with that reason.</p>
            </div>
            <p className="small" style={{ marginTop: 8 }}>Only Admins and Managers can close an enquiry.</p>
          </section>
        ) : null}
      </div>

      {e.stage !== 'won' && !archived ? (
        <div style={{ marginTop: 28, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
          <ArchiveEnquiry id={e.id} archived={false} />
        </div>
      ) : null}
    </section>
  )
}
