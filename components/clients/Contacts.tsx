'use client'
// A Client page's Contacts panel: "Add contact", and on each Contact "Edit contact", "Make primary" and
// "Archive contact". Each Contact is an <article> named by the person, so a test finds its buttons inside it.
//   <Contacts clientId={id} contacts={page.contacts} />
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { addContact, archiveContact, updateContact } from '@/app/clients/actions'

export type ContactItem = { id: string; name: string; title: string | null; organisation: string | null; email: string | null; phone: string | null; is_primary: number }

export function Contacts({ clientId, contacts }: { clientId: string; contacts: ContactItem[] }) {
  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id="contacts">Contacts</h2>
        <Dialog title="Add contact" trigger="Add contact" triggerClass="btn sm quiet">
          <ContactForm clientId={clientId} first={contacts.length === 0} />
        </Dialog>
      </div>
      {contacts.length === 0 && <Empty>No contacts yet.</Empty>}
      {contacts.map((c) => <ContactCard key={c.id} clientId={clientId} contact={c} />)}
    </>
  )
}

function ContactCard({ clientId, contact: c }: { clientId: string; contact: ContactItem }) {
  const { pending, error, act } = useAct()
  return (
    <article className="note" aria-label={c.name}>
      <div className="row" style={{ gap: '8px 12px' }}><b>{c.name}</b>{c.is_primary ? <span className="chip">Primary</span> : null}</div>
      {(c.title || c.organisation) && <p className="small" style={{ marginTop: 4 }}>{[c.title, c.organisation].filter(Boolean).join(' · ')}</p>}
      {(c.email || c.phone) && (
        <p style={{ margin: '10px 0 0', fontSize: 14 }}>
          {c.email}
          {c.phone && <span className="num" style={{ display: 'block', color: 'var(--ink2)' }}>{c.phone}</span>}
        </p>
      )}
      <div className="row" style={{ gap: '0 14px', marginTop: 8 }}>
        <Dialog title={`Edit ${c.name}`} trigger="Edit contact" triggerClass="textbtn">
          <ContactForm clientId={clientId} contact={c} />
        </Dialog>
        {!c.is_primary && (
          <button className="textbtn" type="button" disabled={pending} onClick={() => act(() => updateContact(clientId, c.id, { isPrimary: true }))}>
            Make primary
          </button>
        )}
        <button className="textbtn" type="button" disabled={pending} onClick={() => act(() => archiveContact(clientId, c.id))}>
          Archive contact
        </button>
      </div>
      <ActError error={error} />
    </article>
  )
}

function ContactForm({ clientId, contact, first = false }: { clientId: string; contact?: ContactItem; first?: boolean }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const pre = contact ? `k-${contact.id}` : 'k-new'
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? '')
        const fields = { name: s('name'), title: s('title'), organisation: s('organisation'), email: s('email'), phone: s('phone') }
        if (contact) act(() => updateContact(clientId, contact.id, fields), () => close())
        else act(() => addContact(clientId, { ...fields, isPrimary: f.get('primary') === 'on' }), () => close())
      }}
    >
      <div className="fields">
        <div className="field"><label htmlFor={`${pre}-name`}>Name</label><input id={`${pre}-name`} name="name" required maxLength={120} defaultValue={contact?.name ?? ''} /></div>
        <div className="field"><label htmlFor={`${pre}-title`}>Title</label><input id={`${pre}-title`} name="title" maxLength={120} defaultValue={contact?.title ?? ''} /></div>
        <div className="field"><label htmlFor={`${pre}-org`}>Organisation</label><input id={`${pre}-org`} name="organisation" maxLength={160} defaultValue={contact?.organisation ?? ''} /></div>
        <div className="field"><label htmlFor={`${pre}-email`}>Email</label><input id={`${pre}-email`} name="email" type="email" maxLength={200} defaultValue={contact?.email ?? ''} /></div>
        <div className="field"><label htmlFor={`${pre}-phone`}>Phone</label><input id={`${pre}-phone`} name="phone" type="tel" maxLength={40} defaultValue={contact?.phone ?? ''} /></div>
      </div>
      {!contact && (
        <label className="row" style={{ gap: 8, marginTop: 16 }}>
          <input type="checkbox" name="primary" defaultChecked={first} />
          Primary Contact
        </label>
      )}
      <ActError error={error} />
      <p style={{ marginTop: 18 }}>
        <button className="btn solid" type="submit" disabled={pending}>{contact ? 'Save contact' : 'Add the contact'}</button>
      </p>
    </form>
  )
}
