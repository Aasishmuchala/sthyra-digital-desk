'use client'

import { useActionState } from 'react'
import { makeFirstAdmin, type SetupState } from './actions'

export default function SetupForm({ askCode }: { askCode: boolean }) {
  const [state, action, pending] = useActionState<SetupState, FormData>(makeFirstAdmin, { error: null })
  return (
    <form action={action} className="panel" style={{ maxWidth: 520, marginTop: 36 }} aria-labelledby="setup-title">
      <h2 className="h2" id="setup-title">The first admin</h2>
      {askCode ? (
        <div className="field" style={{ marginTop: 24 }}>
          <label htmlFor="setup-code">Setup code</label>
          <input id="setup-code" name="code" type="password" autoComplete="off" maxLength={200} required aria-describedby="setup-code-note" />
          <p className="small" id="setup-code-note" style={{ marginTop: 8 }}>The code set as DESK_SETUP_CODE on the server.</p>
        </div>
      ) : null}
      <div className="field" style={{ marginTop: askCode ? 16 : 24 }}>
        <label htmlFor="setup-name">Your name</label>
        <input id="setup-name" name="name" type="text" autoComplete="name" maxLength={120} required />
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="setup-email">Email</label>
        <input id="setup-email" name="email" type="email" autoComplete="username" maxLength={320} required />
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="setup-pass">Password</label>
        <input id="setup-pass" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={200} required aria-describedby="setup-rule" />
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="setup-again">The same password again</label>
        <input id="setup-again" name="again" type="password" autoComplete="new-password" minLength={10} maxLength={200} required />
      </div>
      <p className="small" id="setup-rule" style={{ marginTop: 12 }}>At least 10 characters. Not your name or email, and not a common password.</p>
      <div className="row" style={{ marginTop: 22 }}>
        <button className="btn solid" type="submit" disabled={pending}>{pending ? 'Setting up…' : 'Make my admin login'}</button>
      </div>
      {state.error ? <p className="small" role="alert" style={{ marginTop: 16 }}>{state.error}</p> : null}
    </form>
  )
}
