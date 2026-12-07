'use client'
// A Template's Stages, in order: each row edits its name, "what happens" and "finished when" and saves them with its
// own "Save"; "Move up", "Move down" and "Remove" act at once. "Add a Stage" at the foot opens a small dialog.
// Inputs are labelled "Name, <Stage>", "What happens, <Stage>", "Finished when, <Stage>".
//   <Stages category="website" stages={view.stages} retainer={false} />
import { useState } from 'react'
import type { Category } from '@/lib/domain'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { addStage, moveStage, removeStage, updateStage } from '@/app/settings/templates/actions'
import { Cell, END_WIDE, MoveButton, RowEnd, gridClass, textClass } from './parts'

export type StageItem = { id: string; name: string; what_happens: string | null; finished_when: string | null }

export function Stages({ category, stages, retainer }: { category: Category; stages: StageItem[]; retainer: boolean }) {
  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id="stages">Stages</h2>
        <span className="small">{retainer ? 'The Stages of each Cycle, in order.' : 'In order, first to last.'}</span>
      </div>
      {stages.length === 0 ? (
        <Empty>No Stages yet.</Empty>
      ) : (
        <div className="scroll">
          <table className={gridClass} style={{ minWidth: 1080 }}>
            <colgroup><col style={{ width: 190 }} /><col /><col style={{ width: '30%' }} /><col style={{ width: END_WIDE }} /></colgroup>
            <thead>
              <tr>
                <th scope="col">Stage</th>
                <th scope="col">What happens</th>
                <th scope="col">Finished when</th>
                <th scope="col"><span className="sr">Changes</span></th>
              </tr>
            </thead>
            <tbody>
              {stages.map((s, i) => <StageRow key={s.id} stage={s} index={i} last={i === stages.length - 1} />)}
            </tbody>
          </table>
        </div>
      )}
      <div className="row" style={{ marginTop: 16 }}>
        <Dialog title="Add a Stage" trigger="Add a Stage" triggerClass="btn sm">
          <StageForm category={category} />
        </Dialog>
      </div>
    </>
  )
}

function StageRow({ stage: s, index, last }: { stage: StageItem; index: number; last: boolean }) {
  const { pending, error, act } = useAct()
  const [name, setName] = useState(s.name)
  const [what, setWhat] = useState(s.what_happens ?? '')
  const [finished, setFinished] = useState(s.finished_when ?? '')
  const [saved, setSaved] = useState(false)
  const edit = (set: (v: string) => void) => (e: { target: { value: string } }) => { setSaved(false); set(e.target.value) }
  const p = `ts-${s.id}`
  return (
    <tr>
      <td>
        <Cell id={`${p}-name`} label={`Name, ${s.name}`}><input id={`${p}-name`} value={name} maxLength={120} onChange={edit(setName)} /></Cell>
      </td>
      <td>
        <Cell id={`${p}-what`} label={`What happens, ${s.name}`}><textarea id={`${p}-what`} className={textClass} rows={2} value={what} maxLength={500} onChange={edit(setWhat)} /></Cell>
      </td>
      <td>
        <Cell id={`${p}-done`} label={`Finished when, ${s.name}`}><textarea id={`${p}-done`} className={textClass} rows={2} value={finished} maxLength={500} onChange={edit(setFinished)} /></Cell>
      </td>
      <td>
        <RowEnd
          pending={pending}
          error={error}
          saved={saved}
          onSave={() => act(() => updateStage(s.id, { name, whatHappens: what, finishedWhen: finished }), () => setSaved(true))}
          onRemove={() => act(() => removeStage(s.id))}
        >
          <MoveButton label="Move up" can={index > 0} pending={pending} onClick={() => act(() => moveStage(s.id, index - 1))} />
          <MoveButton label="Move down" can={!last} pending={pending} onClick={() => act(() => moveStage(s.id, index + 1))} />
        </RowEnd>
      </td>
    </tr>
  )
}

function StageForm({ category }: { category: Category }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? '')
        act(() => addStage(category, { name: s('name'), whatHappens: s('what'), finishedWhen: s('done') }), () => close())
      }}
    >
      <div className="fields">
        <div className="field"><label htmlFor="ns-name">Name</label><input id="ns-name" name="name" maxLength={120} /></div>
        <div className="field"><label htmlFor="ns-what">What happens</label><input id="ns-what" name="what" maxLength={500} /></div>
        <div className="field"><label htmlFor="ns-done">Finished when</label><input id="ns-done" name="done" maxLength={500} /></div>
      </div>
      <p className="small" style={{ marginTop: 12 }}>The new Stage goes last; move it up from its row.</p>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Add</button></p>
    </form>
  )
}
