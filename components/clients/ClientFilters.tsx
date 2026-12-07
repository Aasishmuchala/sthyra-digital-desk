'use client'
// The Clients list's Manager picker and "Search clients" box: one GET form to /clients, so the filter lives in the
// address (?manager=<userId>&q=…). Picking a Manager sends it at once; the search box sends on Enter. The Client status
// tab and "Show archived" in force ride along as hidden fields.
//   <ClientFilters managers={[{ id, name }]} manager={sp.manager} q={sp.q} status={sp.status} archived={archived} />
import s from './clients.module.css'

export function ClientFilters({
  managers,
  manager,
  q,
  status,
  archived,
}: {
  managers: { id: string; name: string }[]
  manager: string
  q: string
  status: string
  archived: boolean
}) {
  return (
    <form className={`row ${s.filters}`} action="/clients" method="get">
      {status && <input type="hidden" name="status" value={status} />}
      {archived && <input type="hidden" name="archived" value="1" />}
      <div className={`field ${s.manager}`}>
        <label htmlFor="manager">Manager</label>
        <select id="manager" name="manager" defaultValue={manager} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">All managers</option>
          {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      <div className={`field ${s.find}`}>
        <label htmlFor="find">Search clients</label>
        <input id="find" name="q" type="search" placeholder="Name, Contact or city" defaultValue={q} />
      </div>
    </form>
  )
}
