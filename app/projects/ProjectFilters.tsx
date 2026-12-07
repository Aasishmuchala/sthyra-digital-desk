'use client'
// The Projects list's Manager picker, drawn and working as the Clients list's (components/clients/ClientFilters.tsx):
// one GET form to /projects, sent the moment a Manager is picked, so the filter lives in the address
// (?manager=<owner_id>). The Project status tab and "Show archived" in force ride along as hidden fields.
//   <ProjectFilters managers={[{ id, name }]} manager={manager} status={status} archived={archived} />
import s from './projects.module.css'

export function ProjectFilters({
  managers,
  manager,
  status,
  archived,
}: {
  managers: { id: string; name: string }[]
  manager: string
  status: string
  archived: boolean
}) {
  return (
    <form className={`row ${s.filters}`} action="/projects" method="get">
      {status && <input type="hidden" name="status" value={status} />}
      {archived && <input type="hidden" name="archived" value="1" />}
      <div className={`field ${s.manager}`}>
        <label htmlFor="f-mgr">Manager</label>
        <select id="f-mgr" name="manager" defaultValue={manager} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">All managers</option>
          {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
    </form>
  )
}
