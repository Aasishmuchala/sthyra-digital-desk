'use client'
// "Edit" on a person's row (Admin only): their details (name, work, phone), Level and Departments in one form. Save
// sends only what changed, one action per part, and stops at the first refusal.
import { useId } from 'react'
import { DEPARTMENTS, DEPARTMENTS_LABEL, LEVELS_LABEL, type Department, type Level } from '@/lib/domain'
import type { Result } from '@/lib/types'
import { Dialog, useDialogClose } from '@/components/ui/Dialog'
import { ActError, useAct } from '@/components/ui/useAct'
import { changeLevel, setDepartments, updateProfile } from '@/app/team/actions'
import { LEVELS_SHOWN } from './InvitePerson'

export type EditablePerson = { id: string; name: string; job: string | null; phone: string | null; level: Level; departments: Department[] }

export function EditPerson({ person }: { person: EditablePerson }) {
  return (
    <Dialog title={`Edit ${person.name}`} trigger="Edit" triggerClass="btn sm quiet" closeLabel="Cancel">
      <EditForm person={person} />
    </Dialog>
  )
}

const OK: Result = { ok: true, data: null }
const same = (a: Department[], b: Department[]) => a.length === b.length && a.every((d) => b.includes(d))

function EditForm({ person }: { person: EditablePerson }) {
  const id = useId()
  const close = useDialogClose()
  const { pending, error, act } = useAct()

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const details = { name: String(f.get('name') ?? ''), job: String(f.get('job') ?? ''), phone: String(f.get('phone') ?? '') }
        const level = String(f.get('level') ?? '')
        const departments = f.getAll('department').map(String) as Department[]
        act(async () => {
          if (details.name.trim() !== person.name || details.job.trim() !== (person.job ?? '') || details.phone.trim() !== (person.phone ?? '')) {
            const r = await updateProfile(person.id, details)
            if (!r.ok) return r
          }
          if (level !== person.level) {
            const r = await changeLevel(person.id, level)
            if (!r.ok) return r
          }
          if (!same(departments, person.departments)) {
            const r = await setDepartments(person.id, departments)
            if (!r.ok) return r
          }
          return OK
        }, () => close())
      }}
    >
      <div className="fields">
        <div className="field"><label htmlFor={`${id}-name`}>Name</label><input id={`${id}-name`} name="name" required maxLength={80} defaultValue={person.name} /></div>
        <div className="field"><label htmlFor={`${id}-job`}>Work</label><input id={`${id}-job`} name="job" maxLength={80} defaultValue={person.job ?? ''} /></div>
        <div className="field"><label htmlFor={`${id}-phone`}>Phone</label><input id={`${id}-phone`} name="phone" type="tel" maxLength={40} defaultValue={person.phone ?? ''} /></div>
        <div className="field"><label htmlFor={`${id}-level`}>Level</label>
          <select id={`${id}-level`} name="level" defaultValue={person.level}>
            {LEVELS_SHOWN.map((l) => <option key={l} value={l}>{LEVELS_LABEL[l]}</option>)}
          </select>
        </div>
      </div>
      <fieldset className="row" style={{ gap: 16, marginTop: 18, border: 0, padding: 0 }}>
        <legend className="lbl">Departments</legend>
        {DEPARTMENTS.map((d) => (
          <label key={d} className="row" style={{ gap: 6 }}>
            <input type="checkbox" name="department" value={d} defaultChecked={person.departments.includes(d)} />{DEPARTMENTS_LABEL[d]}
          </label>
        ))}
      </fieldset>
      <p className="small" style={{ marginTop: 16 }}>A new Level signs them out, so it takes effect at their next sign-in. Departments are labels only.</p>
      <ActError error={error} />
      <p style={{ marginTop: 16 }}><button className="btn solid" type="submit" disabled={pending}>Save</button></p>
    </form>
  )
}
