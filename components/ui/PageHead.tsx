// The top of every screen, as the mock-ups build it: a small eyebrow line, the page's <h1>, one sentence saying what
// the page is for, and the page's main actions on the right.
//   <PageHead eyebrow="Sthyra Digital · 13 clients" title="Clients" lead="Every organisation we work for or are courting.">
//     <Dialog title="Add a client" trigger="New client" triggerClass="btn solid">…</Dialog>
//   </PageHead>
import type { ReactNode } from 'react'

export function PageHead({ eyebrow, title, lead, children }: { eyebrow?: ReactNode; title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className="split">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1 className="h1">{title}</h1>
        {lead ? <p className="lead">{lead}</p> : null}
      </div>
      {children ? <div className="row">{children}</div> : null}
    </div>
  )
}
