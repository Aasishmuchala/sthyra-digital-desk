'use client'
// A Template's Milestones: a name and when it falls, either "Closes <Stage>" (saved with the Stage and no line) or
// a line of its own (saved with the line and no Stage). Each row saves with its own "Save". Inputs are labelled
// "Name, <Milestone>", "When, <Milestone>" and, for a line of its own, "Line, <Milestone>".
//   <Milestones category="website" milestones={view.milestones} stages={stages} />
import { useState } from 'react'
import type { Category } from '@/lib/domain'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { addMilestone, removeMilestone, updateMilestone } from '@/app/settings/templates/actions'
import { Cell, END, RowEnd, gridClass, textClass, whenClass, type StageOption } from './parts'

export type MilestoneItem = { id: string; name: string; stage_id: string | null; when_note: string | null }

const OWN = ''

/** The Milestone's "when", as the library takes it: a Stage it closes, or a line of its own. */
const when = (stage: string, line: string) => (stage ? { stageId: stage, whenNote: null } : { stageId: null, whenNote: line })

function WhenSelect({ id, value, onChange, stages }: { id: string; value: string; onChange: (v: string) => void; stages: StageOption[] }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {stages.map((s) => <option key={s.id} value={s.id}>{`Closes ${s.name}`}</option>)}
      <option value={OWN}>A line of its own</option>
    </select>
  )
}

export function Milestones({ category, milestones, stages }: { category: Category; milestones: MilestoneItem[]; stages: StageOption[] }) {
  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id="milestones">Milestones</h2>
        <span className="small">A Milestone closes a Stage, or says in a line of its own when it falls.</span>
      </div>
      {milestones.length === 0 ? (
        <Empty>No Milestones yet.</Empty>
      ) : (
        <div className="scroll">
          <table className={gridClass} style={{ minWidth: 1000 }}>
            <colgroup><col style={{ width: 280 }} /><col /><col style={{ width: END }} /></colgroup>
            <thead>
              <tr>
                <th scope="col">Milestone</th>
                <th scope="col">When</th>
                <th scope="col"><span className="sr">Changes</span></th>
              </tr>
            </thead>
            <tbody>
              {milestones.map((m) => <MilestoneRow key={`${m.id}:${m.stage_id ?? ''}`} item={m} stages={stages} />)}
            </tbody>
          </table>
        </div>
      )}
      <div className="row" style={{ marginTop: 16 }}>
        <Dialog title="Add a Milestone" trigger="Add a Milestone" triggerClass="btn sm">
          <MilestoneForm category={category} stages={stages} />
        </Dialog>
      </div>
    </>
  )
}

function MilestoneRow({ item: m, stages }: { item: MilestoneItem; stages: StageOption[] }) {
  const { pending, error, act } = useAct()
  const [name, setName] = useState(m.name)
  const [stage, setStage] = useState(m.stage_id ?? OWN)
  const [line, setLine] = useState(m.stage_id ? '' : (m.when_note ?? ''))
  const [saved, setSaved] = useState(false)
  const edit = (set: (v: string) => void) => (v: string) => { setSaved(false); set(v) }
  const p = `tm-${m.id}`
  return (
    <tr>
      <td>
        <Cell id={`${p}-name`} label={`Name, ${m.name}`}><input id={`${p}-name`} value={name} maxLength={120} onChange={(e) => edit(setName)(e.target.value)} /></Cell>
      </td>
      <td>
        <div className={whenClass}>
          <Cell id={`${p}-when`} label={`When, ${m.name}`}><WhenSelect id={`${p}-when`} value={stage} onChange={edit(setStage)} stages={stages} /></Cell>
          {stage === OWN && (
            <Cell id={`${p}-line`} label={`Line, ${m.name}`}><textarea id={`${p}-line`} className={textClass} rows={2} value={line} maxLength={200} onChange={(e) => edit(setLine)(e.target.value)} /></Cell>
          )}
        </div>
      </td>
      <td>
        <RowEnd
          pending={pending}
          error={error}
          saved={saved}
          onSave={() => act(() => updateMilestone(m.id, { name, ...when(stage, line) }), () => setSaved(true))}
          onRemove={() => act(() => removeMilestone(m.id))}
        />
      </td>
    </tr>
  )
}

function MilestoneForm({ category, stages }: { category: Category; stages: StageOption[] }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const [stage, setStage] = useState(stages[0]?.id ?? OWN)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? '')
        act(() => addMilestone(category, { name: s('name'), ...when(stage, s('line')) }), () => close())
      }}
    >
      <div className="fields">
        <div className="field"><label htmlFor="nm-name">Name</label><input id="nm-name" name="name" maxLength={120} /></div>
        <div className="field"><label htmlFor="nm-when">When</label><WhenSelect id="nm-when" value={stage} onChange={setStage} stages={stages} /></div>
        {stage === OWN && <div className="field"><label htmlFor="nm-line">Line</label><input id="nm-line" name="line" maxLength={200} /></div>}
      </div>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Add</button></p>
    </form>
  )
}
