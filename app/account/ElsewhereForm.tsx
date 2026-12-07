'use client'

import { useActionState } from 'react'
import { signOutElsewhere, type AccountState } from './actions'

export default function ElsewhereForm({ others }: { others: number }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(signOutElsewhere, null)
  return (
    <form action={action} className="panel" style={{ maxWidth: 520 }} aria-labelledby="else-title">
      <h2 className="h2" id="else-title">Sign out everywhere else</h2>
      <p className="small" style={{ marginTop: 12 }}>
        {others === 0 ? 'You are signed in only here.' : `You are also signed in on ${others} other ${others === 1 ? 'browser or device' : 'browsers or devices'}.`}{' '}
        This ends those, and keeps you signed in here.
      </p>
      <div className="row" style={{ marginTop: 20 }}>
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Signing out…' : 'Sign out everywhere else'}</button>
      </div>
      {state ? <p className="small" role={state.ok ? 'status' : 'alert'} style={{ marginTop: 16 }}>{state.message}</p> : null}
    </form>
  )
}
