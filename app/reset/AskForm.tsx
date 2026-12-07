'use client'

import { useActionState } from 'react'
import { askForLink, type AskState } from './actions'

export default function AskForm() {
  const [state, action, pending] = useActionState<AskState, FormData>(askForLink, { done: false, error: null })
  if (state.done) {
    return (
      <div className="panel" style={{ marginTop: 36, maxWidth: 520 }} role="status">
        <p>If that address has a login, we have sent it a link.</p>
        <p className="small" style={{ marginTop: 12 }}>The link works once, within the hour. If nothing arrives, check your spam folder or ask an Admin.</p>
      </div>
    )
  }
  return (
    <form action={action} className="panel" style={{ marginTop: 36, maxWidth: 520 }}>
      <div className="field">
        <label htmlFor="reset-email">Email</label>
        <input id="reset-email" name="email" type="email" autoComplete="username" maxLength={320} required />
      </div>
      <div className="row" style={{ marginTop: 22 }}>
        <button className="btn solid" type="submit" disabled={pending}>{pending ? 'Sending…' : 'Send me a link'}</button>
      </div>
      {state.error ? <p className="small" role="alert" style={{ marginTop: 16 }}>{state.error}</p> : null}
    </form>
  )
}
