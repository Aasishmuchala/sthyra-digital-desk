'use client'
// A Client page's notes log: "Add note" (its kind and the day it happened) and, for its author or an Admin, "Archive
// note". Newest day first, as clientPage gives them. Each note is an <article> named by its day and author.
//   <Notes clientId={id} notes={page.notes} today={today()} meId={user.id} admin={user.level === 'admin'} />
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { NOTE_KINDS, NOTE_KINDS_LABEL, type NoteKind } from '@/lib/domain'
import { daysBetween, fmtDay, fmtShort } from '@/lib/format'
import { addNote, archiveNote } from '@/app/clients/actions'

export type NoteItem = { id: string; kind: NoteKind; body: string; happened_on: string; author_id: string; author_name: string | null }

/** 'Today', 'Fri 4 Dec' within the last six days, else '20 Nov'. */
function when(day: string, today: string): string {
  const ago = daysBetween(day, today)
  if (ago === 0) return 'Today'
  if (ago >= 1 && ago <= 6) return fmtDay(day)
  return fmtShort(day)
}

export function Notes({ clientId, notes, today, meId, admin }: { clientId: string; notes: NoteItem[]; today: string; meId: string; admin: boolean }) {
  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id="notes">Notes</h2>
        <Dialog title="Add note" trigger="Add note" triggerClass="btn sm quiet">
          <NoteForm clientId={clientId} today={today} />
        </Dialog>
      </div>
      <p className="small" style={{ marginTop: 14 }}>Written by the team. Never Shared with the Client.</p>
      {notes.length === 0 && <Empty>No notes yet.</Empty>}
      {notes.map((n) => (
        <NoteCard key={n.id} clientId={clientId} note={n} today={today} mine={admin || n.author_id === meId} />
      ))}
    </>
  )
}

function NoteCard({ clientId, note: n, today, mine }: { clientId: string; note: NoteItem; today: string; mine: boolean }) {
  const { pending, error, act } = useAct()
  const head = [when(n.happened_on, today), n.author_name, n.kind === 'note' ? null : NOTE_KINDS_LABEL[n.kind]].filter(Boolean).join(' · ')
  return (
    <article className="note" aria-label={head}>
      <span className="small">{head}</span>
      <p style={{ whiteSpace: 'pre-line' }}>{n.body}</p>
      {mine && (
        <p style={{ marginTop: 4 }}>
          <button className="textbtn" type="button" disabled={pending} onClick={() => act(() => archiveNote(clientId, n.id))}>Archive note</button>
        </p>
      )}
      <ActError error={error} />
    </article>
  )
}

function NoteForm({ clientId, today }: { clientId: string; today: string }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? '')
        act(() => addNote(clientId, { kind: s('kind') as NoteKind, happenedOn: s('on'), body: s('body') }), () => close())
      }}
    >
      <div className="fields">
        <div className="field">
          <label htmlFor="n-kind">Kind</label>
          <select id="n-kind" name="kind" defaultValue="note">
            {NOTE_KINDS.map((k) => <option key={k} value={k}>{NOTE_KINDS_LABEL[k]}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="n-on">Date</label><input id="n-on" name="on" type="date" required defaultValue={today} /></div>
      </div>
      <div className="field" style={{ marginTop: 18 }}><label htmlFor="n-body">Note</label><textarea id="n-body" name="body" required maxLength={5000} /></div>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}>
        <button className="btn solid" type="submit" disabled={pending}>Save note</button>
      </p>
    </form>
  )
}
