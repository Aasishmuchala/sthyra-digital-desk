'use client'
import { MARK, markStyle } from '@/components/shell/mark'

// Shown when a page fails on the server or in the browser. Never shows what went wrong: that stays in the server log.
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="bar" style={{ borderBottom: 0, paddingTop: 28 }}>
        <a className="mark" href="/" style={markStyle(14)}>{MARK}</a>
      </header>
      <main className="wrap" style={{ width: '100%', maxWidth: 1040, paddingTop: 72 }}>
        <p className="eyebrow">Something went wrong</p>
        <h1 className="h1">This page did not load</h1>
        <p className="lead">Something went wrong on our side. Try again.</p>
        <div className="row" style={{ marginTop: 28, gap: 12 }}>
          <button className="btn solid" type="button" onClick={() => retry()}>Try again</button>
          <a className="btn quiet" href="/">Go to your home page</a>
        </div>
      </main>
    </div>
  )
}
