import Link from 'next/link'
import { redirect } from 'next/navigation'
import { currentUser, noPeopleYet } from '@/lib/auth'
import { homeFor } from '@/lib/guard'
import SignInForm from './SignInForm'
import { MARK, markStyle } from '@/components/shell/mark'

export const metadata = { title: 'Sign in · Sthyra Digital' }

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ out?: string | string[] }> }) {
  const user = await currentUser()
  if (user) redirect(homeFor(user.level))
  if (await noPeopleYet()) redirect('/setup')
  const { out } = await searchParams
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="bar" style={{ borderBottom: 0, paddingTop: 28 }}>
        <a className="mark" href="/sign-in" style={markStyle(14)}>{MARK}</a>
      </header>

      <main className="wrap" style={{ width: '100%', maxWidth: 1040, paddingTop: 72 }}>
        <p className="eyebrow">Sthyra Digital</p>
        <h1 className="h1">Sign in</h1>
        <p className="lead">Sign in to the Digital Desk.</p>
        {out === '1' ? <p className="small" role="status" style={{ marginTop: 16 }}>You have been signed out.</p> : null}

        <SignInForm />

        <p className="small" style={{ marginTop: 28 }}>
          <Link href="/reset">Forgotten your password?</Link>
        </p>
      </main>
    </div>
  )
}
