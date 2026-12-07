import Link from 'next/link'
import { requireUser, homeFor } from '@/lib/guard'
import { accountFacts, mustChange } from '@/lib/auth'
import { get } from '@/lib/db'
import { LEVELS_LABEL } from '@/lib/domain'
import { fmtTime } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import PasswordForm, { DetailsForm, MorningForm } from './PasswordForm'
import ElsewhereForm from './ElsewhereForm'

export const metadata = { title: 'Your account · Sthyra Digital' }

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ first?: string | string[] }> }) {
  const user = await requireUser()
  const { first } = await searchParams
  const must = await mustChange(user)
  const facts = await accountFacts(user.id)
  const own = await get<{ phone: string | null; digest: number }>('SELECT phone, digest FROM users WHERE id = ?', user.id)
  return (
    <>
      <DeskBar user={user} current="none" />
      <main className="wrap">
        <p className="eyebrow">Account</p>
        <h1 className="h1">Your account</h1>
        {must ? (
          <div className="panel" role="alert" style={{ maxWidth: 520 }}>
            <h2 className="h3">Choose a new password first</h2>
            <p className="small" style={{ marginTop: 8 }}>
              Your password was set by someone else. Choose your own below before you carry on.
            </p>
          </div>
        ) : (
          <p className="lead">Your login, and the places you are signed in.</p>
        )}

        <dl className="facts" style={{ marginTop: 28 }}>
          <div><dt>Name</dt><dd>{user.name}</dd></div>
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          <div><dt>Level</dt><dd>{LEVELS_LABEL[user.level]}</dd></div>
          <div><dt>Last sign-in</dt><dd>{fmtTime(facts.last_sign_in_at) || 'Not recorded yet'}</dd></div>
          <div><dt>Password last set</dt><dd>{fmtTime(facts.password_changed_at) || 'Not recorded yet'}</dd></div>
        </dl>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, marginTop: 32, alignItems: 'flex-start' }}>
          <PasswordForm home={homeFor(user.level)} first={must || first === '1'} />
          {must ? null : <ElsewhereForm others={Math.max(0, facts.sessions - 1)} />}
        </div>

        {must ? null : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, marginTop: 20, alignItems: 'flex-start' }}>
            <DetailsForm name={user.name} job={user.job ?? ''} phone={own?.phone ?? ''} />
            <MorningForm on={(own?.digest ?? 1) === 1} />
          </div>
        )}

        {must ? null : <p style={{ marginTop: 28 }}><Link className="btn quiet" href={homeFor(user.level)}>Back</Link></p>}
      </main>
    </>
  )
}
