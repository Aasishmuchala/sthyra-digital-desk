'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { changeMyPassword, saveMorningEmail, saveMyDetails, type AccountState } from './actions'

export default function PasswordForm({ home, first }: { home: string; first: boolean }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(changeMyPassword, null)
  return (
    <form action={action} className="panel" style={{ maxWidth: 520 }} aria-labelledby="pw-title">
      <h2 className="h2" id="pw-title">Change your password</h2>
      <div className="field" style={{ marginTop: 20 }}>
        <label htmlFor="pw-current">Your current password</label>
        <input id="pw-current" name="current" type="password" autoComplete="current-password" maxLength={200} required />
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="pw-next">New password</label>
        <input id="pw-next" name="next" type="password" autoComplete="new-password" minLength={10} maxLength={200} required aria-describedby="pw-rule" />
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="pw-again">The new password again</label>
        <input id="pw-again" name="again" type="password" autoComplete="new-password" minLength={10} maxLength={200} required />
      </div>
      <p className="small" id="pw-rule" style={{ marginTop: 12 }}>At least 10 characters. Not your name or email, and not a common password.</p>
      <div className="row" style={{ marginTop: 20 }}>
        <button className="btn solid" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Change my password'}</button>
      </div>
      {state ? <p className="small" role={state.ok ? 'status' : 'alert'} style={{ marginTop: 16 }}>{state.message}</p> : null}
      {state?.ok && first ? <p style={{ marginTop: 16 }}><Link className="btn quiet" href={home}>Carry on</Link></p> : null}
    </form>
  )
}

/** "Your details": name, job line and phone. */
export function DetailsForm({ name, job, phone }: { name: string; job: string; phone: string }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(saveMyDetails, null)
  return (
    <form action={action} className="panel" style={{ maxWidth: 520 }} aria-labelledby="details-title">
      <h2 className="h2" id="details-title">Your details</h2>
      <div className="field" style={{ marginTop: 20 }}>
        <label htmlFor="details-name">Name</label>
        <input id="details-name" name="name" type="text" autoComplete="name" defaultValue={name} maxLength={120} required />
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="details-job">Job line</label>
        <input id="details-job" name="job" type="text" defaultValue={job} maxLength={120} />
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="details-phone">Phone</label>
        <input id="details-phone" name="phone" type="tel" autoComplete="tel" defaultValue={phone} maxLength={40} />
      </div>
      <div className="row" style={{ marginTop: 20 }}>
        <button className="btn solid" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save my details'}</button>
      </div>
      {state ? <p className="small" role={state.ok ? 'status' : 'alert'} style={{ marginTop: 16 }}>{state.message}</p> : null}
    </form>
  )
}

/** "Morning email": the daily list of tasks due and overdue, on or off. */
export function MorningForm({ on }: { on: boolean }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(saveMorningEmail, null)
  return (
    <form action={action} className="panel" style={{ maxWidth: 520 }} aria-labelledby="morning-title">
      <h2 className="h2" id="morning-title">Morning email</h2>
      <div className="field" style={{ marginTop: 20 }}>
        <label htmlFor="morning-on" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <input id="morning-on" name="digest" type="checkbox" defaultChecked={on} style={{ width: 'auto' }} />
          Email me a list of my tasks due and overdue each morning
        </label>
      </div>
      <div className="row" style={{ marginTop: 20 }}>
        <button className="btn solid" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
      </div>
      {state ? <p className="small" role={state.ok ? 'status' : 'alert'} style={{ marginTop: 16 }}>{state.message}</p> : null}
    </form>
  )
}
