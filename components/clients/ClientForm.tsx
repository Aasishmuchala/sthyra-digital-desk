'use client'
// "New client" (on the Clients list) and "Edit client" (on a Client's page): one form in a dialog. The Manager picker
// lists the Admins and Managers; a new Client opens on its own page once it is saved.
//   <NewClient managers={managers} />     <EditClient client={c} managers={managers} />
import { useRouter } from 'next/navigation'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { createClient, updateClient } from '@/app/clients/actions'

export type ManagerOption = { id: string; name: string }
export type ClientFields = {
  id: string
  name: string
  legal_name: string | null
  website: string | null
  industry: string | null
  city: string | null
  billing_address: string | null
  gstin: string | null
  how_found: string | null
  about: string | null
  owner_id: string | null
  owner_name: string | null
}

export function NewClient({ managers }: { managers: ManagerOption[] }) {
  return (
    <Dialog title="New client" trigger="New client" triggerClass="btn solid">
      <ClientForm managers={managers} />
    </Dialog>
  )
}

export function EditClient({ client, managers }: { client: ClientFields; managers: ManagerOption[] }) {
  return (
    <Dialog title="Edit client" trigger="Edit client">
      <ClientForm client={client} managers={managers} />
    </Dialog>
  )
}

function ClientForm({ client, managers }: { client?: ClientFields; managers: ManagerOption[] }) {
  const router = useRouter()
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  const pre = client ? 'ce' : 'cn'
  // The current owner stays on the list even if they are no longer an Admin or a Manager.
  const options = client?.owner_id && !managers.some((m) => m.id === client.owner_id) ? [...managers, { id: client.owner_id, name: client.owner_name ?? '' }] : managers

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const s = (k: string) => String(f.get(k) ?? '')
        const owner = s('owner')
        const fields = {
          name: s('name'),
          legalName: s('legal'),
          website: s('website'),
          industry: s('industry'),
          city: s('city'),
          billingAddress: s('billing'),
          gstin: s('gstin'),
          howFound: s('found'),
          about: s('about'),
          ownerId: owner === '' ? null : owner,
        }
        if (client) act(() => updateClient(client.id, fields), () => close())
        else act(() => createClient(fields), (d) => { close(); router.push(`/clients/${d.id}`) })
      }}
    >
      <div className="fields">
        <div className="field"><label htmlFor={`${pre}-name`}>Name</label><input id={`${pre}-name`} name="name" required maxLength={120} defaultValue={client?.name ?? ''} /></div>
        <div className="field"><label htmlFor={`${pre}-industry`}>Sector</label><input id={`${pre}-industry`} name="industry" maxLength={120} defaultValue={client?.industry ?? ''} /></div>
        <div className="field"><label htmlFor={`${pre}-city`}>City</label><input id={`${pre}-city`} name="city" maxLength={120} defaultValue={client?.city ?? ''} /></div>
        <div className="field">
          <label htmlFor={`${pre}-owner`}>Manager</label>
          <select id={`${pre}-owner`} name="owner" defaultValue={client?.owner_id ?? ''}>
            <option value="">Nobody named</option>
            {options.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor={`${pre}-website`}>Website</label><input id={`${pre}-website`} name="website" maxLength={300} defaultValue={client?.website ?? ''} /></div>
        <div className="field"><label htmlFor={`${pre}-legal`}>Legal name</label><input id={`${pre}-legal`} name="legal" maxLength={200} defaultValue={client?.legal_name ?? ''} /></div>
        <div className="field"><label htmlFor={`${pre}-gstin`}>GSTIN</label><input id={`${pre}-gstin`} name="gstin" maxLength={30} defaultValue={client?.gstin ?? ''} /></div>
        <div className="field"><label htmlFor={`${pre}-found`}>How they found us</label><input id={`${pre}-found`} name="found" maxLength={300} defaultValue={client?.how_found ?? ''} /></div>
      </div>
      <div className="field" style={{ marginTop: 18 }}><label htmlFor={`${pre}-billing`}>Billing address</label><textarea id={`${pre}-billing`} name="billing" maxLength={500} defaultValue={client?.billing_address ?? ''} /></div>
      <div className="field" style={{ marginTop: 18 }}><label htmlFor={`${pre}-about`}>About</label><textarea id={`${pre}-about`} name="about" maxLength={5000} defaultValue={client?.about ?? ''} /></div>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}>
        <button className="btn solid" type="submit" disabled={pending}>{client ? 'Save client' : 'Add client'}</button>
      </p>
    </form>
  )
}
