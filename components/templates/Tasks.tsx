'use client'
// A Template's tasks. Starter tasks: Stage, task, Department and the due day as docs/templates.md types it ("Days"
// for Fixed-scope: 4; "Day of month" for a Retainer: 12, -5, Next 3). "First Cycle only" tasks (a Retainer's
// first month): task and Department. Each row saves with its own "Save"; the due day is sent only when it was
// changed, so a row whose day no longer fits the kind can still be renamed. Inputs are labelled
// "Task, <task>", "Stage, <task>", "Department, <task>", "Days, <task>" or "Day of month, <task>".
//   <Tasks category="website" kind="fixed" tasks={rows} stages={stages} />
//   <Tasks category="social_media" kind="retainer" tasks={firstRows} stages={stages} firstCycle />
import { useState } from 'react'
import { DEPARTMENTS, DEPARTMENTS_LABEL, type Category, type Department, type WorkstreamKind } from '@/lib/domain'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { addTask, removeTask, updateTask } from '@/app/settings/templates/actions'
import { Cell, END, RowEnd, StageSelect, gridClass, numClass, type StageOption } from './parts'

/** `due` is the rule as a person types it ('' for none). */
export type TaskItem = { id: string; title: string; stage_id: string | null; department: Department | null; due: string }

const dueWord = (kind: WorkstreamKind) => (kind === 'retainer' ? 'Day of month' : 'Days')
const dept = (v: string): Department | null => (v ? (v as Department) : null)

function DepartmentSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">No Department</option>
      {DEPARTMENTS.map((d) => <option key={d} value={d}>{DEPARTMENTS_LABEL[d]}</option>)}
    </select>
  )
}

export function Tasks({ category, kind, tasks, stages, firstCycle = false }: {
  category: Category
  kind: WorkstreamKind
  tasks: TaskItem[]
  stages: StageOption[]
  firstCycle?: boolean
}) {
  const id = firstCycle ? 'first-cycle' : 'tasks'
  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id={id}>{firstCycle ? 'First Cycle only' : 'Starter tasks'}</h2>
        <span className="small">
          {firstCycle
            ? 'Made once, in a Retainer’s first Cycle, with no Stage and no date.'
            : kind === 'retainer'
              ? 'Made for every Cycle. Day of month: 12 is the 12th, -5 is five days before the 1st, Next 3 is the 3rd of the next month.'
              : 'Days: the working day of its Stage by which the task is due, 1 to 60.'}
        </span>
      </div>
      {tasks.length === 0 ? (
        <Empty>No tasks yet.</Empty>
      ) : (
        <div className="scroll">
          <table className={gridClass} style={{ minWidth: firstCycle ? 860 : 1080 }}>
            <colgroup>
              {!firstCycle && <col style={{ width: 180 }} />}
              <col />
              <col style={{ width: 190 }} />
              {!firstCycle && <col style={{ width: 130 }} />}
              <col style={{ width: END }} />
            </colgroup>
            <thead>
              <tr>
                {!firstCycle && <th scope="col">Stage</th>}
                <th scope="col">Task</th>
                <th scope="col">Department</th>
                {!firstCycle && <th scope="col">{dueWord(kind)}</th>}
                <th scope="col"><span className="sr">Changes</span></th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => <TaskRow key={`${t.id}:${t.stage_id ?? ''}`} task={t} kind={kind} stages={stages} firstCycle={firstCycle} />)}
            </tbody>
          </table>
        </div>
      )}
      <div className="row" style={{ marginTop: 16 }}>
        <Dialog title={firstCycle ? 'Add a first Cycle task' : 'Add a task'} trigger={firstCycle ? 'Add a first Cycle task' : 'Add a task'} triggerClass="btn sm">
          <TaskForm category={category} kind={kind} stages={stages} firstCycle={firstCycle} />
        </Dialog>
      </div>
    </>
  )
}

function TaskRow({ task: t, kind, stages, firstCycle }: { task: TaskItem; kind: WorkstreamKind; stages: StageOption[]; firstCycle: boolean }) {
  const { pending, error, act } = useAct()
  const [title, setTitle] = useState(t.title)
  const [stage, setStage] = useState(t.stage_id ?? '')
  const [department, setDepartment] = useState<string>(t.department ?? '')
  const [due, setDue] = useState(t.due)
  const [saved, setSaved] = useState(false)
  const edit = (set: (v: string) => void) => (v: string) => { setSaved(false); set(v) }
  const p = `tt-${t.id}`
  const save = () =>
    act(
      () =>
        updateTask(
          t.id,
          firstCycle
            ? { title, department: dept(department) }
            : { title, stageId: stage || null, department: dept(department), ...(due !== t.due ? { due } : {}) },
        ),
      () => setSaved(true),
    )
  return (
    <tr>
      {!firstCycle && (
        <td>
          <Cell id={`${p}-stage`} label={`Stage, ${t.title}`}><StageSelect id={`${p}-stage`} value={stage} onChange={edit(setStage)} stages={stages} /></Cell>
        </td>
      )}
      <td>
        <Cell id={`${p}-title`} label={`Task, ${t.title}`}><input id={`${p}-title`} value={title} maxLength={120} onChange={(e) => edit(setTitle)(e.target.value)} /></Cell>
      </td>
      <td>
        <Cell id={`${p}-dept`} label={`Department, ${t.title}`}><DepartmentSelect id={`${p}-dept`} value={department} onChange={edit(setDepartment)} /></Cell>
      </td>
      {!firstCycle && (
        <td>
          <Cell id={`${p}-due`} label={`${dueWord(kind)}, ${t.title}`}><input id={`${p}-due`} className={numClass} value={due} maxLength={12} onChange={(e) => edit(setDue)(e.target.value)} /></Cell>
        </td>
      )}
      <td>
        <RowEnd pending={pending} error={error} saved={saved} onSave={save} onRemove={() => act(() => removeTask(t.id))} />
      </td>
    </tr>
  )
}

function TaskForm({ category, kind, stages, firstCycle }: { category: Category; kind: WorkstreamKind; stages: StageOption[]; firstCycle: boolean }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const [stage, setStage] = useState('')
  const [department, setDepartment] = useState('')
  const p = firstCycle ? 'nf' : 'nt'
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? '')
        const input = firstCycle
          ? { title: s('title'), department: dept(department), firstCycleOnly: true }
          : { title: s('title'), stageId: stage || null, department: dept(department), due: s('due') }
        act(() => addTask(category, input), () => close())
      }}
    >
      <div className="fields">
        {!firstCycle && (
          <div className="field"><label htmlFor={`${p}-stage`}>Stage</label><StageSelect id={`${p}-stage`} value={stage} onChange={setStage} stages={stages} /></div>
        )}
        <div className="field"><label htmlFor={`${p}-title`}>Task</label><input id={`${p}-title`} name="title" maxLength={120} /></div>
        <div className="field"><label htmlFor={`${p}-dept`}>Department</label><DepartmentSelect id={`${p}-dept`} value={department} onChange={setDepartment} /></div>
        {!firstCycle && (
          <div className="field">
            <label htmlFor={`${p}-due`}>{dueWord(kind)}</label>
            <input id={`${p}-due`} name="due" maxLength={12} placeholder={kind === 'retainer' ? '12, -5 or Next 3' : '4'} />
          </div>
        )}
      </div>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Add</button></p>
    </form>
  )
}
