'use client'
// A set-password link, shown once right after it was made (as Settings shows it): it is not kept anywhere the page
// can read again, so a reload loses it.
import { useState } from 'react'

export function OneTimeLink({ who, link }: { who: string; link: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div role="status">
      <p className="small">Set-password link for {who}: <b className="code" style={{ wordBreak: 'break-all' }}>{link}</b></p>
      <p className="small" style={{ marginTop: 10 }}>
        <button
          className="btn quiet sm"
          type="button"
          onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false))}
        >
          {copied ? 'Copied' : 'Copy the link'}
        </button>
      </p>
      <p className="small" style={{ marginTop: 10 }}>Send this link to them. It works once and for 7 days.</p>
    </div>
  )
}
