'use client'
// "Invite person" (Admin only): name, email, work, phone, Level and Departments. On success the dialog stays open and
// shows the one-time set-password link in place of the form.
import { useId, useState } from 'react'
import { DEPARTMENTS, DEPARTMENTS_LABEL, LEVELS_LABEL, type Department } from '@/lib/domain'
import { Dialog } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { invitePerson } from '@/app/team/actions'
import { OneTimeLink } from './OneTimeLink'

export const LEVELS_SHOWN = ['member', 'manager', 'admin'] as const

export function InvitePerson() {
  return (
    <Dialog title="Invite a person" trigger="Invite person" triggerClass="btn solid">
      <InviteForm />
    </Dialog>
  )
}

function InviteForm() {
  const id = useId()
  const { pending, error, act } = useAct()
  const [made, setMade] = useState<{ who: string; link: string } | null>(null)

  if (made) return <OneTimeLink who={made.who} link={made.link} />
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const name = String(f.get('name') ?? '')
        const departments = f.getAll('department').map(String) as Department[]
        act(
          () => invitePerson({ name, email: String(f.get('email') ?? ''), job: String(f.get('job') ?? ''), phone: String(f.get('phone') ?? ''), level: String(f.get('level') ?? ''), departments }),
          (data) => setMade({ who: name.trim(), link: data.link }),
        )
      }}
    >
      <div className="fields">
        <div className="field"><label htmlFor={`${id}-name`}>Name</label><input id={`${id}-name`} name="name" required maxLength={80} /></div>
        <div className="field"><label htmlFor={`${id}-email`}>Email</label><input id={`${id}-email`} name="email" type="email" required maxLength={120} /></div>
        <div className="field"><label htmlFor={`${id}-job`}>Work</label><input id={`${id}-job`} name="job" maxLength={80} /></div>
        <div className="field"><label htmlFor={`${id}-phone`}>Phone</label><input id={`${id}-phone`} name="phone" type="tel" maxLength={40} /></div>
        <div className="field"><label htmlFor={`${id}-level`}>Level</label>
          <select id={`${id}-level`} name="level" defaultValue="member">
            {LEVELS_SHOWN.map((l) => <option key={l} value={l}>{LEVELS_LABEL[l]}</option>)}
          </select>
        </div>
      </div>
      <fieldset className="row" style={{ gap: 16, marginTop: 18, border: 0, padding: 0 }}>
        <legend className="lbl">Departments</legend>
        {DEPARTMENTS.map((d) => (
          <label key={d} className="row" style={{ gap: 6 }}><input type="checkbox" name="department" value={d} />{DEPARTMENTS_LABEL[d]}</label>
        ))}
      </fieldset>
      <p className="small" style={{ marginTop: 16 }}>They choose their own password through a link that works once. It is emailed to them and shown here once.</p>
      <ActError error={error} />
      <p style={{ marginTop: 16 }}><button className="btn solid" type="submit" disabled={pending}>Send invite</button></p>
    </form>
  )
}
