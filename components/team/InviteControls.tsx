'use client'
// A pending invite's two controls (Admin only): "Resend" makes a fresh link (emailed again) and shows it once under
// the buttons; "Cancel invite" asks first, then uses up the person's links and switches their access off.
import { useState } from 'react'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { cancelInvite, resendInvite } from '@/app/team/actions'
import { OneTimeLink } from './OneTimeLink'
import s from './team.module.css'

export function InviteControls({ id, name }: { id: string; name: string }) {
  const { pending, error, act } = useAct()
  const [link, setLink] = useState<string | null>(null)
  return (
    <>
      <span className={`row ${s.inviteButtons}`}>
        <button type="button" className="btn sm" disabled={pending} onClick={() => act(() => resendInvite(id), (d) => setLink(d.link))}>Resend</button>
        <Dialog title={`Cancel the invite for ${name}`} trigger="Cancel invite" triggerClass="btn sm quiet" closeLabel="Keep it">
          <CancelForm id={id} />
        </Dialog>
      </span>
      <ActError error={error} />
      {link ? <div style={{ marginTop: 12, textAlign: 'left' }}><OneTimeLink who={name} link={link} /></div> : null}
    </>
  )
}

function CancelForm({ id }: { id: string }) {
  const close = useDialogClose()
  const { pending, error, act } = useAct()
  return (
    <div>
      <p>Their invite link stops working and they cannot sign in. Nothing is deleted.</p>
      <ActError error={error} />
      <p style={{ marginTop: 16 }}>
        <button type="button" className="btn solid" disabled={pending} onClick={() => act(() => cancelInvite(id), () => close())}>Cancel the invite</button>
      </p>
    </div>
  )
}
