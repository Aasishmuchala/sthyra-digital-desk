import Link from 'next/link'
import { requireUser, homeFor } from '@/lib/guard'
import { all } from '@/lib/db'
import { fmtTime } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { markAllRead } from './actions'

export const metadata = { title: 'Notices · Sthyra Digital' }

type Notice = { id: string; at: string; title: string; body: string | null; href: string | null; read_at: string | null }

const safe = (href: string | null) => (href && href.startsWith('/') && !href.startsWith('//') ? href : null)

export default async function NoticesPage() {
  const user = await requireUser()
  const notices = await all<Notice>(
    'SELECT id, at, title, body, href, read_at FROM notices WHERE user_id = ? ORDER BY at DESC LIMIT 200',
    user.id,
  )
  const unread = notices.filter((n) => !n.read_at).length
  return (
    <>
      <DeskBar user={user} current="none" />
      <main className="wrap">
        <p className="eyebrow">Notices</p>
        <h1 className="h1">What has happened</h1>
        <p className="lead">
          {notices.length === 0 ? 'Nothing yet. When something needs you, it shows up here.' : unread === 0 ? 'You have read everything.' : unread === 1 ? 'One new notice.' : `${unread} new notices.`}
        </p>
        {unread > 0 && (
          <form action={markAllRead} style={{ marginTop: 20 }}>
            <button className="btn quiet sm" type="submit">Mark all as read</button>
          </form>
        )}
        {notices.length > 0 && (
          <section className="panel" style={{ marginTop: 28 }} aria-label="Your notices">
            {notices.map((n) => {
              const href = safe(n.href)
              return (
                <article className="note" key={n.id}>
                  <div className="row" style={{ gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                    {!n.read_at && <span className="chip solid">New</span>}
                    {href ? <Link href={href}><b>{n.title}</b></Link> : <b>{n.title}</b>}
                    <span className="small">{fmtTime(n.at)}</span>
                  </div>
                  {n.body && <p>{n.body}</p>}
                </article>
              )
            })}
          </section>
        )}
        <p style={{ marginTop: 28 }}><Link className="btn quiet" href={homeFor(user.level)}>Back</Link></p>
      </main>
    </>
  )
}
