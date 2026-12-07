// The Workstreams of a Project page, one section each in the mock-up's order (./Section.tsx), each with
// id="ws-<category>" so /projects/SD-26-011#ws-website lands on it. Under them: the note on Deliverable states, and for
// Admin and Manager the archived Workstreams (with "Show archived") and the quiet "Show archived" / "Hide archived"
// link. On an archived Project (`locked`) the note leaves out how to change a Deliverable state, since nothing can be
// changed there. Server component; plain data in from ./load.ts.
//   <Workstreams sections={ws.sections} on={on} staff={staff} people={people} query={{ cycle, archived }} archived={…} locked={…} />
import Link from 'next/link'
import { CATEGORIES_LABEL, type Category } from '@/lib/domain'
import { Empty } from '@/components/ui/Empty'
import { wsAnchor } from '@/components/project/words'
import { RestoreWorkstream } from './AddWorkstream'
import { Section, type Hrefs } from './Section'
import type { Person, SectionView } from './types'

/** '?cycle=2026-11&archived=1', or '' when there is nothing to keep. */
function search(q: { cycle?: string | null; archived?: boolean; d?: string | null }): string {
  const p = new URLSearchParams()
  if (q.cycle) p.set('cycle', q.cycle)
  if (q.archived) p.set('archived', '1')
  if (q.d) p.set('d', q.d)
  const s = p.toString()
  return s ? `?${s}` : ''
}

export function Workstreams({ code, sections, on, staff, people, query, archivedWorkstreams, locked }: {
  code: string
  sections: SectionView[]
  on: string
  staff: boolean
  people: Person[]
  /** What the address asks for now: the Cycle viewed and "Show archived". */
  query: { cycle: string | null; archived: boolean }
  /** The archived Workstreams, listed only with "Show archived" (Admin and Manager). */
  archivedWorkstreams: { id: string; category: Category }[]
  /** The Project is archived: a record, with nothing to select. */
  locked?: boolean
}) {
  const base = `/projects/${code}`
  const hrefsFor = (w: SectionView): Hrefs => {
    const at = `#${wsAnchor(w.category)}`
    return {
      history: (id) => `${base}${search({ ...query, d: id })}${at}`,
      cycle: (month) => `${base}${search({ archived: query.archived, cycle: month })}${at}`,
      close: `${base}${search(query)}${at}`,
    }
  }
  return (
    <>
      {sections.length === 0 ? <Empty>This project has no Workstreams yet.</Empty> : null}
      {sections.map((w) => (
        <Section key={w.id} w={w} on={on} staff={staff} people={people} hrefs={hrefsFor(w)} />
      ))}

      {staff && query.archived ? (
        <section className="panel" aria-labelledby="ws-archived">
          <div className="panel-head"><h2 className="h2" id="ws-archived">Archived workstreams</h2></div>
          {archivedWorkstreams.length === 0 ? (
            <Empty>No archived Workstreams on this project.</Empty>
          ) : (
            <table className="tbl" aria-label="Archived workstreams">
              <tbody>
                {archivedWorkstreams.map((a) => (
                  <tr key={a.id}>
                    <td>{CATEGORIES_LABEL[a.category]}</td>
                    <td style={{ textAlign: 'right' }}><RestoreWorkstream id={a.id} name={CATEGORIES_LABEL[a.category]} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ) : null}

      <p className="small" style={{ marginTop: 18 }}>
        {locked ? null : 'Deliverable state is set by hand for now: select a state to change it. '}Revision rounds count the client&apos;s requests for changes, two agreed by
        default. Internal review is not a round.
      </p>
      {staff ? (
        <p className="small" style={{ marginTop: 10 }}>
          <Link href={`${base}${search({ cycle: query.cycle, archived: !query.archived })}`}>{query.archived ? 'Hide archived' : 'Show archived'}</Link>
        </p>
      ) : null}
    </>
  )
}
