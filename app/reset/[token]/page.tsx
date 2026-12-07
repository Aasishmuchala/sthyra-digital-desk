import Link from 'next/link'
import { liveToken } from '@/lib/notify/tokens'
import ChooseForm from './ChooseForm'
import { MARK, markStyle } from '@/components/shell/mark'

// `same-origin`: the link (and its token) never reaches another site in a Referer, while a form the browser posts
// itself (no JavaScript) still says it comes from the desk; `no-referrer` made that Origin `null`, which is refused.
export const metadata = { title: 'Choose your password · Sthyra Digital', referrer: 'same-origin' }

export default async function ChoosePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const live = await liveToken(token)
  const invite = live?.kind === 'invite'
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="bar" style={{ borderBottom: 0, paddingTop: 28 }}>
        <a className="mark" href="/sign-in" style={markStyle(14)}>{MARK}</a>
      </header>
      <main className="wrap" style={{ width: '100%', maxWidth: 1040, paddingTop: 72 }}>
        <p className="eyebrow">Sthyra Digital</p>
        {live ? (
          <>
            <h1 className="h1">{invite ? `Welcome, ${live.name.split(/\s+/)[0]}` : 'Choose a new password'}</h1>
            <p className="lead">
              {invite ? `Choose the password you will sign in with, together with ${live.email}.` : `For ${live.email}. Once it is saved, you sign in again everywhere.`}
            </p>
            <ChooseForm token={token} email={live.email} button={invite ? 'Save my password' : 'Save the new password'} />
          </>
        ) : (
          <>
            <h1 className="h1">This link no longer works</h1>
            <p className="lead">It has expired or has been used already. Ask for a new one; it takes a minute.</p>
            <p style={{ marginTop: 28 }} className="row">
              <Link className="btn solid" href="/reset">Send me a new link</Link>
              <Link className="btn quiet" href="/sign-in">Back to sign in</Link>
            </p>
          </>
        )}
      </main>
    </div>
  )
}
