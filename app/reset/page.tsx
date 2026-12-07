import Link from 'next/link'
import AskForm from './AskForm'
import { MARK, markStyle } from '@/components/shell/mark'

export const metadata = { title: 'Forgotten your password? · Sthyra Digital' }

export default function ResetPage() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="bar" style={{ borderBottom: 0, paddingTop: 28 }}>
        <a className="mark" href="/sign-in" style={markStyle(14)}>{MARK}</a>
      </header>
      <main className="wrap" style={{ width: '100%', maxWidth: 1040, paddingTop: 72 }}>
        <p className="eyebrow">Sthyra Digital</p>
        <h1 className="h1">Forgotten your password?</h1>
        <p className="lead">Enter the email address you sign in with. We will send it a link to choose a new password.</p>
        <AskForm />
        <p style={{ marginTop: 28 }}><Link className="btn quiet" href="/sign-in">Back to sign in</Link></p>
      </main>
    </div>
  )
}
