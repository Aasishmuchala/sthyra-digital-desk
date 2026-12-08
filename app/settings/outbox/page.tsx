import Link from 'next/link'
import { requireUser } from '@/lib/guard'
import { all } from '@/lib/db'
import { fmtTime } from '@/lib/format'
import { DeskBar } from '@/components/shell/Bars'
import { DESK_BASE, emailProblem, mailSettings } from '@/lib/notify/mail'
import SendAgain from './SendAgain'

export const metadata = { title: 'Outbox · Sthyra Digital' }

type Row = {
  id: string
  at: string
  to_email: string
  to_name: string | null
  subject: string
  text: string
  status: 'queued' | 'sent' | 'failed' | 'held'
  tries: number
  last_error: string | null
  sent_at: string | null
  kind: string | null
}

const WORD: Record<Row['status'], string> = { queued: 'Waiting', sent: 'Sent', failed: 'Failed', held: 'Held' }

export default async function OutboxPage() {
  const user = await requireUser('admin')
  const settings = mailSettings()
  const problem = emailProblem(settings)
  const rows = await all<Row>(
    'SELECT id, at, to_email, to_name, subject, text, status, tries, last_error, sent_at, kind FROM outbox ORDER BY at DESC LIMIT 200',
  )
  // Show the body as it would arrive; a password-reset link is hidden so this page cannot be used to take over an account.
  const shown = (r: Row) => {
    const body = settings.publicUrl ? r.text.split(DESK_BASE).join(settings.publicUrl) : r.text
    return r.kind === 'reset' ? body.replace(/\/reset\/[A-Za-z0-9_-]+/g, '/reset/…') : body
  }
  return (
    <>
      <DeskBar user={user} current="settings" />
      <main className="wrap">
        <p className="eyebrow">Settings · Outbox</p>
        <h1 className="h1">Emails from the desk</h1>
        <p className="lead">
          {problem ? `Email is not set up, so nothing is sent: each email is kept here as held. ${problem}` : `Email is set up. Emails go out from ${settings.from}.`}
        </p>
        {rows.length === 0 ? (
          <p className="small" style={{ marginTop: 28 }}>No emails yet. They appear here when someone is given a login or a task, when the morning email of tasks due goes out, or when someone asks for a new password.</p>
        ) : (
          <div className="panel scroll" style={{ marginTop: 28 }}>
            <table className="tbl">
              <caption className="small" style={{ textAlign: 'left', paddingBottom: 8 }}>The last {rows.length} emails, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">To</th>
                  <th scope="col">Subject</th>
                  <th scope="col">Status</th>
                  <th scope="col">Send again</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{fmtTime(r.at)}</td>
                    <td>
                      {r.to_name ?? r.to_email}
                      {r.to_name ? <span className="sub">{r.to_email}</span> : null}
                    </td>
                    <td>
                      <details>
                        <summary>{r.subject}</summary>
                        <pre className="small" style={{ whiteSpace: 'pre-wrap', marginTop: 8, fontFamily: 'inherit' }}>{shown(r)}</pre>
                      </details>
                    </td>
                    <td>
                      <span className={r.status === 'sent' ? 'chip' : 'chip mute'}>{WORD[r.status]}</span>
                      {r.status === 'sent' && r.sent_at ? <span className="sub">{fmtTime(r.sent_at)}</span> : null}
                      {r.tries > 0 && r.status !== 'sent' ? <span className="sub">{r.tries === 1 ? 'Tried once' : `Tried ${r.tries} times`}</span> : null}
                      {r.last_error && r.status !== 'sent' ? <span className="sub">{r.last_error}</span> : null}
                    </td>
                    <td>
                      {r.status === 'failed' || r.status === 'held' ? <SendAgain id={r.id} disabled={r.status === 'held' && problem !== null} /> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p style={{ marginTop: 28 }}><Link className="btn quiet" href="/settings">Back to settings</Link></p>
      </main>
    </>
  )
}
