'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Result } from '@/lib/types'

export function DesignChoices({ mode, setMode }: { mode: string; setMode: (m: string) => Promise<Result> }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  const run = (job: () => Promise<Result>) => start(async () => { const r = await job(); setError(r.ok ? '' : r.error); router.refresh() })
  return (
    <>
      <div className="row" role="group" aria-label="Who chooses the design">
        <span className="lbl">Who chooses</span>
        <button className="btn sm" type="button" aria-pressed={mode === 'each'} disabled={pending} onClick={() => run(() => setMode('each'))}>Each person picks their own</button>
        <button className="btn sm" type="button" aria-pressed={mode === 'one'} disabled={pending} onClick={() => run(() => setMode('one'))}>One design for everyone</button>
      </div>
      {error && <p className="small late" role="alert">{error}</p>}
    </>
  )
}
