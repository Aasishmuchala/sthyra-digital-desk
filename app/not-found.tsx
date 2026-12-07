import { MARK, markStyle } from '@/components/shell/mark'
export default function NotFound() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="bar" style={{ borderBottom: 0, paddingTop: 28 }}>
        <a className="mark" href="/" style={markStyle(14)}>{MARK}</a>
      </header>
      <main className="wrap" style={{ width: '100%', maxWidth: 1040, paddingTop: 72 }}>
        <p className="eyebrow">Not found</p>
        <h1 className="h1">There is nothing here</h1>
        <p className="lead">The page may have moved, or it belongs to a project you cannot see.</p>
        <div className="row" style={{ marginTop: 28 }}>
          <a className="btn solid" href="/">Go to your home page</a>
        </div>
      </main>
    </div>
  )
}
