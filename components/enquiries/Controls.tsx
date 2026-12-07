'use client'
// The open Enquiry's controls on its panel: "Move to <next Stage>", "Mark as Lost" (asks for the reason), "Mark as Won"
// (makes the Project, then goes to its page), and "Add a note". Each refusal stays on screen in ActError.
import { useRouter } from 'next/navigation'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { CATEGORIES_LABEL, ENQUIRY_STAGES_LABEL, WORKSTREAM_KINDS, WORKSTREAM_KINDS_LABEL, type Category, type EnquiryStage, type WorkstreamKind } from '@/lib/domain'
import { addEnquiryNote, markLost, markWon, moveEnquiry } from '@/app/enquiries/actions'
import { amountOf } from './amount'
import type { Choice } from './EnquiryForm'

export function MoveStage({ id, to }: { id: string; to: EnquiryStage }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <button type="button" className="btn sm" disabled={pending} onClick={() => act(() => moveEnquiry(id, to))}>
        Move to {ENQUIRY_STAGES_LABEL[to]}
      </button>
      <ActError error={error} />
    </>
  )
}

function LostForm({ id }: { id: string }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const reason = String(new FormData(e.currentTarget).get('reason') ?? '')
        act(() => markLost(id, reason), () => close())
      }}
    >
      <div className="field">
        <label htmlFor="lost-reason">Reason</label>
        <textarea id="lost-reason" name="reason" maxLength={500} placeholder="Why it did not go ahead, in a line" />
      </div>
      <ActError error={error} />
      <p className="row" style={{ marginTop: 18 }}>
        <button className="btn solid sm" type="submit" disabled={pending}>Close as Lost</button>
      </p>
    </form>
  )
}

export function MarkLost({ id }: { id: string }) {
  return (
    <Dialog title="Mark as Lost" trigger="Mark as Lost" triggerClass="btn quiet" closeLabel="Cancel">
      <LostForm id={id} />
    </Dialog>
  )
}

export type WonDefaults = {
  title: string
  categories: Category[]
  /** Each Category's Template kind. */
  kinds: Partial<Record<Category, WorkstreamKind>>
  /** The Expected value; null when there is none or the viewer may not see money. */
  value: { amount: number | null; monthly: boolean } | null
  money: boolean
  /** The Admins and Managers, and who is chosen at first. */
  managers: Choice[]
  managerId: string
  today: string
}

function WonForm({ id, d }: { id: string; d: WonDefaults }) {
  const router = useRouter()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const text = (k: string) => String(f.get(k) ?? '').trim()
        const workstreams = d.categories.map((category) => ({ category, kind: (text(`kind-${category}`) || undefined) as WorkstreamKind | undefined }))
        const money = d.money ? { agreedValue: amountOf(text('agreed')), agreedMonthly: f.get('monthly') === 'on' } : {}
        act(
          () =>
            markWon(id, {
              projectName: text('name'),
              workstreams,
              ...money,
              ownerId: text('manager') || null,
              startOn: text('start') || null,
              dueOn: text('due') || null,
            }),
          (made) => router.push(`/projects/${made.code}`),
        )
      }}
    >
      <div className="field">
        <label htmlFor="won-name">Project name</label>
        <input id="won-name" name="name" maxLength={200} defaultValue={d.title} />
      </div>
      <div style={{ marginTop: 18 }}>
        <p className="lbl">One workstream per category</p>
        {d.categories.map((c) => (
          <fieldset key={c} className="row" style={{ gap: 16, marginTop: 10, border: 0, padding: 0 }}>
            <legend className="h3" style={{ padding: 0, marginBottom: 6 }}>{CATEGORIES_LABEL[c]}</legend>
            {WORKSTREAM_KINDS.map((k) => (
              <label key={k} className="row" style={{ gap: 6 }}>
                <input type="radio" name={`kind-${c}`} value={k} defaultChecked={(d.kinds[c] ?? 'fixed') === k} />
                {WORKSTREAM_KINDS_LABEL[k]}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      <div className="fields" style={{ marginTop: 18 }}>
        {d.money ? (
          <div>
            <div className="field">
              <label htmlFor="won-agreed">Agreed value</label>
              <input id="won-agreed" name="agreed" inputMode="numeric" placeholder="In rupees" defaultValue={d.value?.amount ?? ''} />
            </div>
            <label className="row small" style={{ gap: 6, marginTop: 8 }}>
              <input type="checkbox" name="monthly" defaultChecked={d.value?.monthly ?? false} />
              a month
            </label>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="won-manager">Manager</label>
          <select id="won-manager" name="manager" defaultValue={d.managerId}>
            {d.managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="won-start">Start date</label>
          <input id="won-start" name="start" type="date" defaultValue={d.today} />
        </div>
        <div className="field">
          <label htmlFor="won-due">Target date</label>
          <input id="won-due" name="due" type="date" />
        </div>
      </div>
      <ActError error={error} />
      <p className="row" style={{ marginTop: 18 }}>
        <button className="btn solid sm" type="submit" disabled={pending}>Create the project</button>
      </p>
    </form>
  )
}

export function MarkWon({ id, defaults }: { id: string; defaults: WonDefaults }) {
  return (
    <Dialog title="Mark as Won" trigger="Mark as Won" closeLabel="Cancel">
      <WonForm id={id} d={defaults} />
    </Dialog>
  )
}

export function NoteForm({ clientId, enquiryId }: { clientId: string; enquiryId: string }) {
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const body = String(new FormData(form).get('body') ?? '')
        act(() => addEnquiryNote(clientId, enquiryId, body), () => form.reset())
      }}
    >
      <div className="field" style={{ marginTop: 8 }}>
        <label htmlFor="add-note">Add a note</label>
        <textarea id="add-note" name="body" maxLength={5000} placeholder="What you learned, in a line or two" />
      </div>
      <ActError error={error} />
      <div className="row" style={{ marginTop: 12 }}>
        <button type="submit" className="btn sm" disabled={pending}>Add note</button>
      </div>
    </form>
  )
}
