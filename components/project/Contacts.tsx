'use client'
// "Choose contacts" (Admin and Manager): which of the Client's Contacts this Project involves. The ticks replace the
// list (setProjectContacts).
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { setContacts } from '@/app/projects/actions'

export type ContactChoice = { id: string; name: string; title: string | null }

export function ChooseContacts({ projectId, choices, chosen }: { projectId: string; choices: ContactChoice[]; chosen: string[] }) {
  return (
    <Dialog title="Contacts on this project" trigger="Choose contacts" triggerClass="btn sm quiet">
      <Form projectId={projectId} choices={choices} chosen={chosen} />
    </Dialog>
  )
}

function Form({ projectId, choices, chosen }: { projectId: string; choices: ContactChoice[]; chosen: string[] }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  if (choices.length === 0) return <Empty>This Client has no Contacts yet. Add them on the Client&apos;s page.</Empty>
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const ids = new FormData(e.currentTarget).getAll('contact').map(String)
        act(() => setContacts(projectId, ids), () => close())
      }}
    >
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 10 }}>
        <legend className="lbl">The Client&apos;s Contacts</legend>
        {choices.map((c) => (
          <label key={c.id} className="row" style={{ gap: 8 }}>
            <input type="checkbox" name="contact" value={c.id} defaultChecked={chosen.includes(c.id)} />
            {c.title ? `${c.name}, ${c.title}` : c.name}
          </label>
        ))}
      </fieldset>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Save contacts</button></p>
    </form>
  )
}
