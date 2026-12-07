'use client'

import { useActionState } from 'react'
import { signInAction, type SignInState } from './actions'

export default function SignInForm() {
  const [state, action, pending] = useActionState<SignInState, FormData>(signInAction, { error: null })
  return (
    <form action={action} className="panel" style={{ maxWidth: 520, marginTop: 44 }} aria-labelledby="signin-title">
      <p className="eyebrow">For the team</p>
      <h2 className="h2" id="signin-title" style={{ marginTop: 8 }}>Sign in</h2>
      <div className="field" style={{ marginTop: 24 }}>
        <label htmlFor="signin-email">Email</label>
        <input id="signin-email" name="email" type="email" autoComplete="username" placeholder="you@sthyradigital.com" required />
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="signin-pass">Password</label>
        <input id="signin-pass" name="password" type="password" autoComplete="current-password" required />
      </div>
      <div className="row" style={{ marginTop: 22 }}>
        <button className="btn solid" type="submit" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      </div>
      {state.error ? <p className="small" role="alert" style={{ marginTop: 16 }}>{state.error}</p> : null}
    </form>
  )
}
