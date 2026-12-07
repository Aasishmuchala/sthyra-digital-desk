'use client'
// "Change value" (Admin and Manager): the Agreed value in whole rupees, with the "a month" tick for a Retainer's fee.
// An empty amount clears it.
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { setValue } from '@/app/projects/actions'

export function ValueForm({ projectId, amount, monthly }: { projectId: string; amount: number | null; monthly: boolean }) {
  return (
    <Dialog title="Change the agreed value" trigger="Change value" triggerClass="btn sm quiet">
      <Form projectId={projectId} amount={amount} monthly={monthly} />
    </Dialog>
  )
}

function Form({ projectId, amount, monthly }: { projectId: string; amount: number | null; monthly: boolean }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const raw = String(f.get('amount') ?? '').replace(/[₹,\s]/g, '')
        // Not a number goes as -1, which setAgreedValue refuses in its own words.
        const n = raw === '' ? null : /^\d+$/.test(raw) ? Number(raw) : -1
        act(() => setValue(projectId, n, f.get('monthly') === 'on'), () => close())
      }}
    >
      <div className="field">
        <label htmlFor="v-amount">Agreed value in rupees</label>
        <input id="v-amount" name="amount" inputMode="numeric" defaultValue={amount ?? ''} />
      </div>
      <label className="row" style={{ gap: 6, marginTop: 12 }}>
        <input type="checkbox" name="monthly" defaultChecked={monthly} />a month
      </label>
      <ActError error={error} />
      <p style={{ marginTop: 18 }}><button className="btn solid" type="submit" disabled={pending}>Save value</button></p>
    </form>
  )
}
