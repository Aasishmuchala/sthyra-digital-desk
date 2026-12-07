'use client'

import { useActionState } from 'react'
import { chooseNewPassword, type ChooseState } from '../actions'

export default function ChooseForm({ token, email, button }: { token: string; email: string; button: string }) {
  const [state, action, pending] = useActionState<ChooseState, FormData>(chooseNewPassword, { error: null })
  return (
    <form action={action} className="panel" style={{ marginTop: 36, maxWidth: 520 }}>
      <input type="hidden" name="token" value={token} />
      {/* Lets a password manager save the new password against the right address. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className="field">
        <label htmlFor="new-pass">New password</label>
        <input id="new-pass" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={200} required />
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="new-pass-again">The same again</label>
        <input id="new-pass-again" name="again" type="password" autoComplete="new-password" minLength={10} maxLength={200} required />
      </div>
      <p className="small" style={{ marginTop: 12 }}>At least 10 characters. A few unrelated words are easy to remember and hard to guess.</p>
      <div className="row" style={{ marginTop: 22 }}>
        <button className="btn solid" type="submit" disabled={pending}>{pending ? 'Saving…' : button}</button>
      </div>
      {state.error ? <p className="small" role="alert" style={{ marginTop: 16 }}>{state.error}</p> : null}
    </form>
  )
}
