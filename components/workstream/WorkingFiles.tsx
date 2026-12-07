// The Project page's "Working files" panel: every live link of the Project, newest first, each with where it points
// (read from its address) and the Workstream (and Deliverable) it belongs to. "Add link" for anyone on the Project; "Archive" on your own
// link (Admin and Manager: any). On an archived Project (`locked`) the links are only listed: no "Add link", no
// "Archive". Server component; plain data in.
import { Empty } from '@/components/ui/Empty'
import { AddLink, ArchiveLink } from './LinkForms'
import type { LinkTarget, LinkView } from './types'

export function WorkingFiles({ projectId, links, canAdd, staff, workstreams, locked }: {
  projectId: string
  links: LinkView[]
  canAdd: boolean
  staff: boolean
  /** The Workstreams a link may belong to, each with the Deliverables it may name. */
  workstreams: LinkTarget[]
  /** The Project is archived. */
  locked?: boolean
}) {
  return (
    <section className="panel" aria-labelledby="files">
      <div className="panel-head">
        <h2 className="h2" id="files">Working files</h2>
        {canAdd && !locked ? <AddLink projectId={projectId} workstreams={workstreams} /> : null}
      </div>
      {links.length === 0 ? (
        <Empty>No links yet.</Empty>
      ) : (
        <table className="tbl" aria-label="Working file links">
          <tbody>
            {links.map((l) => (
              <tr key={l.id}>
                <td>
                  <a id={`file-${l.id}`} href={l.url} target="_blank" rel="noreferrer"><b>{l.title}</b></a>
                  <span className="sub">{[l.host, l.where].filter(Boolean).join(' · ')}</span>
                </td>
                {!locked && (staff || l.mine) ? <td style={{ textAlign: 'right', verticalAlign: 'top' }}><ArchiveLink id={l.id} title={l.title} /></td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="small" style={{ marginTop: 12 }}>Links only. The files stay in Figma and Google Drive; the Desk stores no files yet.</p>
    </section>
  )
}
