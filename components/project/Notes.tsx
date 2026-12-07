'use client'
// The Project's notes (Admin and Manager only; the Client never sees them): "Add note" with its kind and day, and
// "Archive" on a note its author (or an Admin) may archive. On an archived Project (`locked`) the notes are only read.
import { NOTE_KINDS, NOTE_KINDS_LABEL, type NoteKind } from '@/lib/domain'
import { fmtShort } from '@/lib/format'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { addProjectNote, archiveProjectNote } from '@/app/projects/actions'

export type NoteItem = { id: string; kind: NoteKind; body: string; happened_on: string; author_name: string | null; mine: boolean }

export function Notes({ projectId, notes, on, locked }: { projectId: string; notes: NoteItem[]; on: string; locked?: boolean }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id="notes">Notes</h2>
        {locked ? null : (
          <Dialog title="Add a note" trigger="Add note" triggerClass="btn sm quiet">
            <AddForm projectId={projectId} on={on} />
          </Dialog>
        )}
      </div>
      {notes.length === 0 ? <Empty>No notes yet.</Empty> : null}
      {notes.map((n) => (
        <div key={n.id} className="note">
          <b>{n.author_name ?? 'Someone'}</b> <span className="small">· {NOTE_KINDS_LABEL[n.kind]} · {fmtShort(n.happened_on)}</span>
          <p>{n.body}</p>
          {n.mine && !locked ? (
            <p style={{ marginTop: 6 }}>
              <button type="button" className="btn sm quiet" disabled={pending} onClick={() => act(() => archiveProjectNote(n.id))}>Archive</button>
            </p>
          ) : null}
        </div>
      ))}
      <ActError error={error} />
      <p className="small" style={{ marginTop: 4 }}>Internal. The client never sees these.</p>
    </>
  )
}

function AddForm({ projectId, on }: { projectId: string; on: string }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        act(
          () => addProjectNote(projectId, { kind: String(f.get('kind') ?? 'note') as NoteKind, body: String(f.get('body') ?? ''), happenedOn: String(f.get('on') ?? '') }),
          () => close(),
        )
      }}
    >
      <div className="fields">
        <div className="field">
          <label htmlFor="n-kind">Kind</label>
          <select id="n-kind" name="kind" defaultValue="note">
            {NOTE_KINDS.map((k) => <option key={k} value={k}>{NOTE_KINDS_LABEL[k]}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="n-on">Date</label><input id="n-on" name="on" type="date" required defaultValue={on} /></div>
      </div>
      <div className="field" style={{ marginTop: 18 }}>
        <label htmlFor="n-body">Note</label>
        <textarea id="n-body" name="body" rows={4} required maxLength={5000} />
      </div>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Save note</button></p>
    </form>
  )
}
