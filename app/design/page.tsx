import Link from 'next/link'
import { requireUser, homeFor } from '@/lib/guard'
import { DEFAULT_THEME, THEMES, designCountWords, getSetting, isTheme } from '@/lib/themes'
import { DeskBar } from '@/components/shell/Bars'
import { ThemeGrid } from './ThemeGrid'
import { chooseMyDesign } from './actions'

export default async function DesignPage() {
  const user = await requireUser()
  const one = (await getSetting('design_mode', 'each')) === 'one'
  const clientSet = user.level === 'client' && (await getSetting('client_theme', 'same')) !== 'same'
  const locked = one || clientSet
  const own = isTheme(user.theme) ? user.theme : DEFAULT_THEME
  const current = one ? await getSetting('studio_theme', DEFAULT_THEME) : clientSet ? await getSetting('client_theme', 'same') : own
  return (
    <>
      <DeskBar user={user} current={user.level === 'admin' ? 'settings' : 'none'} />
      <main className="wrap">
        <p className="eyebrow">Design</p>
        <h1 className="h1">Choose your design</h1>
        <p className="lead">{designCountWords()} complete designs. Click one and the whole tool changes at once.</p>
        {locked && (
          <p className="small" style={{ marginTop: 12 }}>
            {one ? 'The studio has chosen one design for everyone, so it cannot be changed here.' : 'The studio has set one design for clients, so it cannot be changed here.'}
          </p>
        )}
        <ThemeGrid themes={THEMES.map((t) => ({ ...t }))} current={current} disabled={locked} pick={chooseMyDesign} />
        <p style={{ marginTop: 28 }}><Link className="btn quiet" href={homeFor(user.level)}>Back</Link></p>
      </main>
    </>
  )
}
