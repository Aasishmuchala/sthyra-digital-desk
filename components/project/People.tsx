'use client'
// The People on a Project. Admin and Manager add someone from the team ("Add person") and take someone off ("Remove
// <name>"), which is refused while they still have open tasks here; the refusal stays under the list (`canEdit`: not on
// an archived Project). `staff` chooses the closing line: Admin and Manager read why Members see it, a Member why they
// do. Each person shows their work (`job`), else their Departments.
import { Avatar } from '@/components/ui/Avatar'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { addPerson, removePerson } from '@/app/projects/actions'

export type Member = { user_id: string; name: string; about: string | null }

export function People({ projectId, members, choices, staff, canEdit }: {
  projectId: string
  members: Member[]
  /** The team who are not on it yet; empty for a Member. */
  choices: { id: string; name: string; about: string | null }[]
  /** Admin or Manager: chooses the closing sentence. */
  staff: boolean
  /** May add and remove people now (staff, and the Project is not archived). */
  canEdit: boolean
}) {
  const { pending, error, act } = useAct()
  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id="people">People</h2>
        <div className="row" style={{ gap: 10 }}>
          <span className="code">{members.length}</span>
          {canEdit && choices.length > 0 ? (
            <Dialog title="Add a person to this project" trigger="Add person" triggerClass="btn sm quiet">
              <AddForm projectId={projectId} choices={choices} />
            </Dialog>
          ) : null}
        </div>
      </div>
      {members.length === 0 ? <Empty>Nobody is on this project yet.</Empty> : null}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {members.map((m, i) => (
          <li key={m.user_id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: i < members.length - 1 ? '1px solid var(--line)' : undefined }}>
            <Avatar name={m.name} beside />
            <span>{m.name}{m.about ? <span className="small" style={{ display: 'block' }}>{m.about}</span> : null}</span>
            {canEdit ? (
              <button
                type="button"
                className="textbtn"
                style={{ marginLeft: 'auto' }}
                aria-label={`Remove ${m.name}`}
                disabled={pending}
                onClick={() => act(() => removePerson(projectId, m.user_id))}
              >
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <ActError error={error} />
      <p className="small" style={{ marginTop: 12 }}>
        {staff ? 'Members see this project because they are on it.' : 'You see this project because you are on it.'}
      </p>
    </>
  )
}

function AddForm({ projectId, choices }: { projectId: string; choices: { id: string; name: string; about: string | null }[] }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const id = String(new FormData(e.currentTarget).get('person') ?? '')
        act(() => addPerson(projectId, id), () => close())
      }}
    >
      <div className="field">
        <label htmlFor="m-person">Person</label>
        <select id="m-person" name="person" required defaultValue="">
          <option value="" disabled>Choose a person</option>
          {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Add to project</button></p>
    </form>
  )
}
