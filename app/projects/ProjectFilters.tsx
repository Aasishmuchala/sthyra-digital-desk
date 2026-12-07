'use client'
// The Projects list's three pickers, Category, Manager and Client, drawn and working as the Clients list's
// (components/clients/ClientFilters.tsx): one GET form to /projects, sent the moment one is picked, so the filters
// live in the address (?category=<key>, ?manager=<owner_id>, ?client=<id>). The Project status tab and "Show
// archived" in force ride along as hidden fields.
//   <ProjectFilters categories={[{ id, name }]} category={c} managers={[{ id, name }]} manager={m}
//     clients={[{ id, name }]} client={k} status={status} archived={archived} />
import s from './projects.module.css'

type Option = { id: string; name: string }

export function ProjectFilters({
  categories,
  category,
  managers,
  manager,
  clients,
  client,
  status,
  archived,
}: {
  categories: Option[]
  category: string
  managers: Option[]
  manager: string
  clients: Option[]
  client: string
  status: string
  archived: boolean
}) {
  return (
    <form className={`row ${s.filters}`} action="/projects" method="get">
      {status && <input type="hidden" name="status" value={status} />}
      {archived && <input type="hidden" name="archived" value="1" />}
      <div className={`field ${s.picker}`}>
        <label htmlFor="f-cat">Category</label>
        <select id="f-cat" name="category" defaultValue={category} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className={`field ${s.picker}`}>
        <label htmlFor="f-mgr">Manager</label>
        <select id="f-mgr" name="manager" defaultValue={manager} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">All managers</option>
          {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      <div className={`field ${s.picker}`}>
        <label htmlFor="f-client">Client</label>
        <select id="f-client" name="client" defaultValue={client} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
    </form>
  )
}
