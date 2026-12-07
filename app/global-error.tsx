'use client'

import './globals.css'
import { MARK, markStyle } from '@/components/shell/mark'

// Shown when even the outer frame of the app fails. It replaces the root layout, so it brings its own page and styles,
// in the default design. Never shows what went wrong: that stays in the server log.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <head>
        <title>Sthyra Digital</title>
        <meta name="robots" content="noindex, nofollow" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@1,6..96,400..700&family=IBM+Plex+Mono:wght@400;500&family=Manrope:wght@400..800&display=swap"
        />
      </head>
      <body className="pg" style={{ margin: 0, minHeight: '100vh' }}>
        <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
          <header className="bar" style={{ borderBottom: 0, paddingTop: 28 }}>
            <a className="mark" href="/" style={markStyle(14)}>{MARK}</a>
          </header>
          <main className="wrap" style={{ width: '100%', maxWidth: 1040, paddingTop: 72 }}>
            <p className="eyebrow">Something went wrong</p>
            <h1 className="h1">The desk did not load</h1>
            <p className="lead">Something went wrong on our side. Try again.</p>
            <div className="row" style={{ marginTop: 28, gap: 12 }}>
              <button className="btn solid" type="button" onClick={() => retry()}>Try again</button>
              <a className="btn quiet" href="/">Go to your home page</a>
            </div>
          </main>
        </div>
      </body>
    </html>
  )
}
