'use client'

import { useActionState } from 'react'
import { sendAgain, type ResendState } from './actions'

export default function SendAgain({ id, disabled }: { id: string; disabled: boolean }) {
  const [state, action, pending] = useActionState<ResendState, FormData>(sendAgain, null)
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button className="btn quiet sm" type="submit" disabled={disabled || pending}>{pending ? 'Sending…' : 'Send again'}</button>
      {state?.error ? <span className="sub" role="alert">{state.error}</span> : null}
    </form>
  )
}
