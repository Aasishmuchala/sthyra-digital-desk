'use client'
// "Add workstream" in the Project page's header (Admin and Manager): a dialog offering only the Categories this Project
// has neither live nor archived (an archived one is restored from "Show archived" instead), with its kind.
import { CATEGORIES_LABEL, WORKSTREAM_KINDS, WORKSTREAM_KINDS_LABEL, type Category, type WorkstreamKind } from '@/lib/domain'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { addWorkstreamTo, restoreWorkstreamNow } from '@/app/projects/[code]/workstream-actions'

export function AddWorkstream({ projectId, choices }: { projectId: string; choices: Category[] }) {
  if (choices.length === 0) return null
  return (
    <Dialog title="Add a workstream" trigger="Add workstream" triggerClass="btn solid">
      <AddForm projectId={projectId} choices={choices} />
    </Dialog>
  )
}

function AddForm({ projectId, choices }: { projectId: string; choices: Category[] }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const kind = String(f.get('kind') ?? '')
        const input = {
          category: String(f.get('category') ?? '') as Category,
          ...(kind ? { kind: kind as WorkstreamKind } : {}),
        }
        act(() => addWorkstreamTo(projectId, input), () => close())
      }}
    >
      <div className="fields">
        <div className="field">
          <label htmlFor="ws-category">Category</label>
          <select id="ws-category" name="category" required defaultValue="">
            <option value="" disabled>Choose a category</option>
            {choices.map((c) => <option key={c} value={c}>{CATEGORIES_LABEL[c]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ws-kind">Kind</label>
          <select id="ws-kind" name="kind" defaultValue="">
            <option value="">As its Template says</option>
            {WORKSTREAM_KINDS.map((k) => <option key={k} value={k}>{WORKSTREAM_KINDS_LABEL[k]}</option>)}
          </select>
        </div>
      </div>
      <p className="small" style={{ marginTop: 10 }}>Its Stages, tasks, Deliverables and Milestones are copied from the Category&apos;s Template.</p>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Add workstream</button></p>
    </form>
  )
}

export function RestoreWorkstream({ id, name }: { id: string; name: string }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <button type="button" className="textbtn" disabled={pending} aria-label={`Restore ${name}`} onClick={() => act(() => restoreWorkstreamNow(id))}>Restore</button>
      <ActError error={error} />
    </>
  )
}
