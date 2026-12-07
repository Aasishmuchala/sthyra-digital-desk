'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { DEPARTMENTS, DEPARTMENTS_LABEL, LEVELS_LABEL, type Department } from '@/lib/domain'
import type { Result } from '@/lib/types'

export type Person = { id: string; name: string; job: string | null; level: string; departments: Department[]; active: number; open: number; me: boolean }
type Secret = { link: string }
type Acts = {
  add: (i: { name: string; email: string; job: string; phone: string; level: string; departments: Department[] }) => Promise<Result<Secret>>
  level: (id: string, level: string) => Promise<Result>
  access: (id: string, on: boolean) => Promise<Result>
  reset: (id: string) => Promise<Result<Secret>>
  departments: (id: string, departments: Department[]) => Promise<Result>
}

const LEVELS_SHOWN = ['member', 'manager', 'admin'] as const

export function People({ people, acts }: { people: Person[]; acts: Acts }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  const [secret, setSecret] = useState<{ who: string; link: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [adding, setAdding] = useState(false)

  const go = (job: () => Promise<Result<Secret> | Result>, who?: string) =>
    start(async () => {
      const r = await job()
      if (!r.ok) { setError(r.error); setSecret(null); return }
      setError('')
      const d = r.data as Secret | null
      setSecret(d && 'link' in d && who ? { who, link: d.link } : null)
      setCopied(false)
      if (d && 'link' in d) setAdding(false)
      router.refresh()
    })

  return (
    <>
      <div className="panel-head">
        <h2 className="h2" id="people">People</h2>
        <button className="btn sm" type="button" onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add a person'}</button>
      </div>
      {error && <p className="small late" role="alert" style={{ padding: '0 20px' }}>{error}</p>}
      {secret && (
        <div className="note" role="status" style={{ margin: '0 20px 16px' }}>
          <p className="small">Set-password link for {secret.who}: <b className="code" style={{ wordBreak: 'break-all' }}>{secret.link}</b></p>
          <p className="small">
            <button
              className="btn quiet sm"
              type="button"
              onClick={() => navigator.clipboard?.writeText(secret.link).then(() => setCopied(true), () => setCopied(false))}
            >
              {copied ? 'Copied' : 'Copy the link'}
            </button>
          </p>
          <p className="small">Send this link to them. It works once and for 7 days.</p>
        </div>
      )}
      {adding && (
        <form
          style={{ padding: '0 20px 20px' }}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const name = String(f.get('name') ?? '')
            const departments = f.getAll('department').map(String) as Department[]
            go(() => acts.add({ name, email: String(f.get('email') ?? ''), job: String(f.get('job') ?? ''), phone: String(f.get('phone') ?? ''), level: String(f.get('level') ?? ''), departments }), name)
          }}
        >
          <div className="fields">
            <div className="field"><label htmlFor="p-name">Name</label><input id="p-name" name="name" required maxLength={80} /></div>
            <div className="field"><label htmlFor="p-email">Email</label><input id="p-email" name="email" type="email" required maxLength={120} /></div>
            <div className="field"><label htmlFor="p-job">Work</label><input id="p-job" name="job" maxLength={80} /></div>
            <div className="field"><label htmlFor="p-phone">Phone</label><input id="p-phone" name="phone" type="tel" maxLength={40} /></div>
            <div className="field"><label htmlFor="p-level">Level</label>
              <select id="p-level" name="level" defaultValue="member">
                {LEVELS_SHOWN.map((l) => <option key={l} value={l}>{LEVELS_LABEL[l]}</option>)}
              </select>
            </div>
          </div>
          <fieldset className="row" style={{ gap: 16, marginTop: 16, border: 0, padding: 0 }}>
            <legend className="lbl">Departments</legend>
            {DEPARTMENTS.map((d) => (
              <label key={d} className="row" style={{ gap: 6 }}><input type="checkbox" name="department" value={d} />{DEPARTMENTS_LABEL[d]}</label>
            ))}
          </fieldset>
          <p style={{ marginTop: 16 }}><button className="btn solid sm" type="submit" disabled={pending}>Add person</button></p>
        </form>
      )}
      <div className="scroll">
        <table className="tbl" style={{ minWidth: 960 }}>
          <thead><tr><th scope="col">Person</th><th scope="col">Work</th><th scope="col">Level</th><th scope="col">Departments</th><th scope="col">Open tasks</th><th scope="col">Access</th><th scope="col"><span className="lbl">Password</span></th></tr></thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <td><b>{p.name}</b>{p.me && <span className="sub">You</span>}</td>
                <td>{p.job ?? ''}</td>
                <td>
                  <select aria-label={`Level for ${p.name}`} value={p.level} disabled={pending} onChange={(e) => go(() => acts.level(p.id, e.target.value))}>
                    {LEVELS_SHOWN.map((l) => <option key={l} value={l}>{LEVELS_LABEL[l]}</option>)}
                  </select>
                </td>
                <td>
                  <span className="row" style={{ gap: 10 }}>
                    {DEPARTMENTS.map((d) => (
                      <label key={d} className="row small" style={{ gap: 4 }}>
                        <input
                          type="checkbox"
                          aria-label={`${DEPARTMENTS_LABEL[d]} for ${p.name}`}
                          checked={p.departments.includes(d)}
                          disabled={pending}
                          onChange={(e) => go(() => acts.departments(p.id, DEPARTMENTS.filter((x) => (x === d ? e.target.checked : p.departments.includes(x)))))}
                        />
                        {DEPARTMENTS_LABEL[d]}
                      </label>
                    ))}
                  </span>
                </td>
                <td className="num">{p.open}</td>
                <td><button className="btn sm quiet" type="button" aria-pressed={p.active === 1} disabled={pending} onClick={() => go(() => acts.access(p.id, p.active !== 1))}>{p.active ? 'On' : 'Off'}</button></td>
                <td><button className="btn sm quiet" type="button" disabled={pending} onClick={() => go(() => acts.reset(p.id), p.name)}>Send a new set-password link</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
