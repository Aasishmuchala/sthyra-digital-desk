'use client'
// A Template's kind: Fixed-scope or Retainer, two pressed-or-not buttons in a group named "Kind". Changing it leaves
// the due days of the tasks as they were typed.
//   <Kind category="website" kind="fixed" />
import { WORKSTREAM_KINDS, WORKSTREAM_KINDS_LABEL, type Category, type WorkstreamKind } from '@/lib/domain'
import { ActError, useAct } from '@/components/ui/useAct'
import { setKind } from '@/app/settings/templates/actions'

export function Kind({ category, kind }: { category: Category; kind: WorkstreamKind }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id="kind">Kind</h2>
        <span className="small">A new Workstream of this Category starts as this kind unless another is chosen when the Enquiry is won.</span>
      </div>
      <div className="row" role="group" aria-label="Kind" style={{ gap: 8, marginTop: 16 }}>
        {WORKSTREAM_KINDS.map((k) => (
          <button
            key={k}
            className="btn sm"
            type="button"
            aria-pressed={k === kind}
            disabled={pending}
            onClick={() => { if (k !== kind) act(() => setKind(category, k)) }}
          >
            {WORKSTREAM_KINDS_LABEL[k]}
          </button>
        ))}
      </div>
      <p className="small" style={{ marginTop: 12 }}>Changing the kind leaves the tasks’ due days as they are.</p>
      <ActError error={error} />
    </>
  )
}
