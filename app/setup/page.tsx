import { notFound } from 'next/navigation'
import { noPeopleYet } from '@/lib/auth'
import SetupForm from './SetupForm'
import { MISSING_CODE, setupCodeState } from './code'
import { MARK, markStyle } from '@/components/shell/mark'

export const metadata = { title: 'Set up · Sthyra Digital' }
export const dynamic = 'force-dynamic'

/** Only while the desk has no people: makes the first admin. Afterwards it does not exist. */
export default async function SetupPage() {
  if (!(await noPeopleYet())) notFound()
  const code = setupCodeState()
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="bar" style={{ borderBottom: 0, paddingTop: 28 }}>
        <a className="mark" href="/setup" style={markStyle(14)}>{MARK}</a>
      </header>
      <main className="wrap" style={{ width: '100%', maxWidth: 1040, paddingTop: 72 }}>
        <p className="eyebrow">Sthyra Digital</p>
        <h1 className="h1">Set up the desk</h1>
        <p className="lead">No one has a login yet. Make yours first: you will be the admin, and you add everyone else from Settings.</p>
        {code === 'missing' ? <p className="lead" role="alert" style={{ marginTop: 36, maxWidth: 520 }}>{MISSING_CODE}</p> : <SetupForm askCode={code === 'ask'} />}
      </main>
    </div>
  )
}
