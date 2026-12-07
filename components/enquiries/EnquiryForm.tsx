'use client'
// "New enquiry" and "Edit": the same fields, inside a Dialog. A new one chooses its Client first, and the Contact
// picker then shows only that Client's Contacts. The note is the Enquiry's description (the panel's "Next step").
// The Expected value fields are drawn only for someone who may see money.
import { useState } from 'react'
import { useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { CATEGORIES, CATEGORIES_LABEL, type Category } from '@/lib/domain'
import { addEnquiry, editEnquiry } from '@/app/enquiries/actions'
import { amountOf } from './amount'

export type Choice = { id: string; name: string }
export type ContactPick = { id: string; client_id: string; name: string; title: string | null }

export type Editing = {
  id: string
  title: string
  description: string | null
  source: string | null
  categories: Category[]
  owner_id: string | null
  contact_id: string | null
  client_id: string
  value: { amount: number | null; monthly: boolean } | null
}

export function EnquiryForm({
  clients,
  contacts,
  people,
  money,
  meId,
  clientId,
  editing,
}: {
  clients: Choice[]
  contacts: ContactPick[]
  /** Who may own an Enquiry: the active Admins, Managers and Members. */
  people: Choice[]
  money: boolean
  meId: string
  /** The Client chosen when the dialog opens ('?new=<clientId>'). */
  clientId?: string | null
  editing?: Editing
}) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const [client, setClient] = useState(editing?.client_id ?? clientId ?? '')
  const theirs = contacts.filter((c) => c.client_id === client)
  const p = editing ? 'ee' : 'ne'

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const text = (k: string) => String(f.get(k) ?? '').trim()
        const categories = f.getAll('category').map(String) as Category[]
        const amount = money ? amountOf(text('value')) : undefined
        const monthly = money ? f.get('monthly') === 'on' : undefined
        const common = {
          title: text('title'),
          categories,
          description: text('description') || null,
          source: text('source') || null,
          ownerId: text('owner') || null,
          contactId: text('contact') || null,
        }
        if (editing) {
          const was = editing.value
          const valueChanged = money && (amount !== (was?.amount ?? null) || monthly !== (was?.monthly ?? false))
          act(() => editEnquiry(editing.id, { ...common, ...(valueChanged ? { expectedValue: amount, expectedMonthly: monthly } : {}) }), () => close())
        } else {
          const valueGiven = money && (amount !== null || monthly)
          act(() => addEnquiry({ clientId: client, ...common, ...(valueGiven ? { expectedValue: amount, expectedMonthly: monthly } : {}) }), () => close())
        }
      }}
    >
      <div className="fields">
        {editing ? null : (
          <div className="field">
            <label htmlFor={`${p}-client`}>Client</label>
            <select id={`${p}-client`} name="client" value={client} onChange={(e) => setClient(e.target.value)}>
              <option value="">Choose a client</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor={`${p}-title`}>Title</label>
          <input id={`${p}-title`} name="title" maxLength={200} defaultValue={editing?.title ?? ''} />
        </div>
        {money ? (
          <div>
            <div className="field">
              <label htmlFor={`${p}-value`}>Expected value</label>
              <input id={`${p}-value`} name="value" inputMode="numeric" placeholder="In rupees" defaultValue={editing?.value?.amount ?? ''} />
            </div>
            <label className="row small" style={{ gap: 6, marginTop: 8 }}>
              <input type="checkbox" name="monthly" defaultChecked={editing?.value?.monthly ?? false} />
              a month
            </label>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor={`${p}-owner`}>Owner</label>
          <select id={`${p}-owner`} name="owner" defaultValue={editing ? (editing.owner_id ?? '') : meId}>
            <option value="">Nobody yet</option>
            {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${p}-contact`}>Contact</label>
          <select id={`${p}-contact`} name="contact" key={client} defaultValue={editing?.contact_id ?? ''}>
            <option value="">No contact</option>
            {theirs.map((c) => <option key={c.id} value={c.id}>{c.title ? `${c.name} · ${c.title}` : c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${p}-source`}>Source</label>
          <input id={`${p}-source`} name="source" maxLength={300} placeholder="How it reached us" defaultValue={editing?.source ?? ''} />
        </div>
      </div>
      <fieldset className="row" style={{ gap: 16, marginTop: 18, border: 0, padding: 0 }}>
        <legend className="lbl">Categories</legend>
        {CATEGORIES.map((c) => (
          <label key={c} className="row" style={{ gap: 6 }}>
            <input type="checkbox" name="category" value={c} defaultChecked={editing?.categories.includes(c) ?? false} />
            {CATEGORIES_LABEL[c]}
          </label>
        ))}
      </fieldset>
      <div className="field" style={{ marginTop: 18 }}>
        <label htmlFor={`${p}-description`}>Note</label>
        <textarea id={`${p}-description`} name="description" maxLength={5000} placeholder="The next step, in a line" defaultValue={editing?.description ?? ''} />
      </div>
      <ActError error={error} />
      <p className="row" style={{ marginTop: 18 }}>
        <button className="btn solid sm" type="submit" disabled={pending}>{editing ? 'Save changes' : 'Add enquiry'}</button>
      </p>
    </form>
  )
}
