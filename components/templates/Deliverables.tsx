'use client'
// A Template's Deliverables: name, the Stage it is made in, Revision rounds and notes, each row saved by its own
// "Save". Inputs are labelled "Name, <Deliverable>", "Made in, <Deliverable>", "Revision rounds, <Deliverable>",
// "Notes, <Deliverable>". Revision rounds are sent as typed (a blank or a word reaches the library, which refuses it).
//   <Deliverables category="website" deliverables={view.deliverables} stages={stages} retainer={false} />
import { useState } from 'react'
import type { Category } from '@/lib/domain'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { addDeliverable, removeDeliverable, updateDeliverable } from '@/app/settings/templates/actions'
import { Cell, END, RowEnd, StageSelect, gridClass, numClass, textClass, type StageOption } from './parts'

export type DeliverableItem = { id: string; name: string; stage_id: string | null; rounds_agreed: number; description: string | null }

/** What was typed in "Revision rounds", as a number; anything that is not one stays NaN for the library to refuse. */
const rounds = (v: string): number => (v.trim() === '' ? NaN : Number(v))

export function Deliverables({ category, deliverables, stages, retainer }: {
  category: Category
  deliverables: DeliverableItem[]
  stages: StageOption[]
  retainer: boolean
}) {
  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id="deliverables">Deliverables</h2>
        <span className="small">{retainer ? 'Made in every Cycle.' : 'What the Client reviews, with the Revision rounds agreed for each.'}</span>
      </div>
      {deliverables.length === 0 ? (
        <Empty>No Deliverables yet.</Empty>
      ) : (
        <div className="scroll">
          <table className={gridClass} style={{ minWidth: 1080 }}>
            <colgroup><col style={{ width: 300 }} /><col style={{ width: 180 }} /><col style={{ width: 160 }} /><col /><col style={{ width: END }} /></colgroup>
            <thead>
              <tr>
                <th scope="col">Deliverable</th>
                <th scope="col">Made in</th>
                <th scope="col">Revision rounds</th>
                <th scope="col">Notes</th>
                <th scope="col"><span className="sr">Changes</span></th>
              </tr>
            </thead>
            <tbody>
              {deliverables.map((d) => <DeliverableRow key={`${d.id}:${d.stage_id ?? ''}`} item={d} stages={stages} />)}
            </tbody>
          </table>
        </div>
      )}
      <div className="row" style={{ marginTop: 16 }}>
        <Dialog title="Add a Deliverable" trigger="Add a Deliverable" triggerClass="btn sm">
          <DeliverableForm category={category} stages={stages} />
        </Dialog>
      </div>
    </>
  )
}

function DeliverableRow({ item: d, stages }: { item: DeliverableItem; stages: StageOption[] }) {
  const { pending, error, act } = useAct()
  const [name, setName] = useState(d.name)
  const [stage, setStage] = useState(d.stage_id ?? '')
  const [count, setCount] = useState(String(d.rounds_agreed))
  const [notes, setNotes] = useState(d.description ?? '')
  const [saved, setSaved] = useState(false)
  const edit = (set: (v: string) => void) => (v: string) => { setSaved(false); set(v) }
  const p = `td-${d.id}`
  return (
    <tr>
      <td>
        <Cell id={`${p}-name`} label={`Name, ${d.name}`}><input id={`${p}-name`} value={name} maxLength={120} onChange={(e) => edit(setName)(e.target.value)} /></Cell>
      </td>
      <td>
        <Cell id={`${p}-stage`} label={`Made in, ${d.name}`}><StageSelect id={`${p}-stage`} value={stage} onChange={edit(setStage)} stages={stages} /></Cell>
      </td>
      <td>
        <Cell id={`${p}-rounds`} label={`Revision rounds, ${d.name}`}><input id={`${p}-rounds`} className={numClass} value={count} inputMode="numeric" maxLength={3} onChange={(e) => edit(setCount)(e.target.value)} /></Cell>
      </td>
      <td>
        <Cell id={`${p}-notes`} label={`Notes, ${d.name}`}><textarea id={`${p}-notes`} className={textClass} rows={2} value={notes} maxLength={500} onChange={(e) => edit(setNotes)(e.target.value)} /></Cell>
      </td>
      <td>
        <RowEnd
          pending={pending}
          error={error}
          saved={saved}
          onSave={() => act(() => updateDeliverable(d.id, { name, stageId: stage || null, roundsAgreed: rounds(count), description: notes }), () => setSaved(true))}
          onRemove={() => act(() => removeDeliverable(d.id))}
        />
      </td>
    </tr>
  )
}

function DeliverableForm({ category, stages }: { category: Category; stages: StageOption[] }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const [stage, setStage] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? '')
        act(() => addDeliverable(category, { name: s('name'), stageId: stage || null, roundsAgreed: rounds(s('rounds')), description: s('notes') }), () => close())
      }}
    >
      <div className="fields">
        <div className="field"><label htmlFor="nd-name">Name</label><input id="nd-name" name="name" maxLength={120} /></div>
        <div className="field"><label htmlFor="nd-stage">Made in</label><StageSelect id="nd-stage" value={stage} onChange={setStage} stages={stages} /></div>
        <div className="field"><label htmlFor="nd-rounds">Revision rounds</label><input id="nd-rounds" name="rounds" inputMode="numeric" maxLength={3} defaultValue="2" /></div>
        <div className="field"><label htmlFor="nd-notes">Notes</label><input id="nd-notes" name="notes" maxLength={500} /></div>
      </div>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Add</button></p>
    </form>
  )
}
