'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Result } from '@/lib/types'

type T = { id: string; name: string; line: string; group?: string; bg: string; panel: string; edge: string; ink: string; accent: string }

export function ThemeGrid({ themes, current, disabled, pick }: { themes: T[]; current: string; disabled?: boolean; pick: (id: string) => Promise<Result> }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  // Under a small heading per group, in the order the groups first appear.
  const groups = [...new Set(themes.map((t) => t.group ?? ''))]
  return (
    <>
      {error && <p className="small late" role="alert">{error}</p>}
      {groups.map((g) => (
        <div key={g} role="group" aria-label={g || undefined}>
          {g && <p className="eyebrow" style={{ marginTop: 28 }}>{g}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 16, marginTop: g ? 12 : 20 }}>
            {themes.filter((t) => (t.group ?? '') === g).map((t) => (
              <button
                key={t.id}
                className="theme-card"
                type="button"
                aria-pressed={t.id === current}
                disabled={disabled || pending}
                style={disabled ? { opacity: 0.6, cursor: 'not-allowed' } : undefined}
                onClick={() =>
                  start(async () => {
                    const r = await pick(t.id)
                    setError(r.ok ? '' : r.error)
                    router.refresh()
                  })
                }
              >
                <span className="theme-swatch" style={{ background: t.bg }}>
                  <i style={{ height: 52, background: t.panel, border: `1px solid ${t.edge}` }} />
                  <i style={{ height: 9, width: '58%', background: t.ink }} />
                  <i style={{ height: 9, width: '34%', background: t.accent }} />
                </span>
                <span className="theme-name"><span>{t.name}</span><span className="code">{t.id === current ? 'In use' : ''}</span></span>
                <span className="theme-line" style={{ display: 'block' }}>{t.line}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  )
}
