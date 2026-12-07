import Link from 'next/link'
import { requireUser } from '@/lib/guard'
import { all } from '@/lib/db'
import { DEFAULT_THEME, THEMES, designCountWords, getSetting, isTheme } from '@/lib/themes'
import { DEPARTMENTS, type Department } from '@/lib/domain'
import { DeskBar } from '@/components/shell/Bars'
import { ThemeGrid } from '../design/ThemeGrid'
import { DesignChoices } from './DesignChoices'
import { People } from './People'
import { setDesignMode, setStudioTheme, addPerson, changeLevel, setAccess, resetPassword, setDepartments } from './actions'

export default async function SettingsPage() {
  const user = await requireUser('admin')
  const mode = (await getSetting('design_mode', 'each')) === 'one' ? 'one' : 'each'
  const studio = await getSetting('studio_theme', DEFAULT_THEME)
  const themes = THEMES.map((t) => ({ ...t }))

  const rows = await all<{ id: string; name: string; job: string | null; level: string; active: number; open: number }>(
    `SELECT u.id, u.name, u.job, u.level, u.active,
       (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id AND t.state != 'done' AND t.archived_at IS NULL) AS open
       FROM users u WHERE u.level != 'client' ORDER BY u.active DESC, u.level, u.name`,
  )
  const deps = await all<{ user_id: string; department: Department }>('SELECT user_id, department FROM user_departments')
  const people = rows.map((p) => ({
    ...p,
    departments: DEPARTMENTS.filter((d) => deps.some((x) => x.user_id === p.id && x.department === d)),
    me: p.id === user.id,
  }))

  return (
    <>
      <DeskBar user={user} current="settings" />
      <main className="wrap">
        <p className="eyebrow">Settings</p>
        <h1 className="h1">How it looks and who sees what</h1>
        <p className="lead">{designCountWords()} complete designs. Click one and this whole screen changes, on every screen of the tool.</p>

        <section style={{ marginTop: 36 }} aria-labelledby="design">
          <h2 className="h2" id="design" style={{ marginBottom: 14 }}>Design</h2>
          <DesignChoices mode={mode} setMode={setDesignMode} />
          <p className="small" style={{ marginTop: 16 }}>
            {mode === 'one'
              ? 'The design you pick below is what everyone sees.'
              : 'The design you pick below changes your own screens, the sign-in page and what new people start with. Other people keep the design they picked; choose "One design for everyone" to change it for them too.'}
          </p>
          <ThemeGrid themes={themes} current={isTheme(studio) ? studio : DEFAULT_THEME} pick={setStudioTheme} />
        </section>

        <section className="panel" style={{ marginTop: 44 }} aria-labelledby="people">
          <People people={people} acts={{ add: addPerson, level: changeLevel, access: setAccess, reset: resetPassword, departments: setDepartments }} />
        </section>

        <section className="panel" aria-labelledby="roles">
          <div className="panel-head">
            <h2 className="h2" id="roles">Who sees what</h2>
            <span className="small">A person has exactly one Level.</span>
          </div>
          <ul className="small" style={{ padding: '0 20px 20px', display: 'grid', gap: 8 }}>
            <li><b>Admin</b>: alone has settings, users and company-wide figures.</li>
            <li><b>Manager</b>: sees every Client and Project.</li>
            <li><b>Member</b>: sees only the Projects they are on, and never sees money. A freelancer brought in for one job is a Member on that one Project.</li>
          </ul>
        </section>

        <p className="row" style={{ gap: 10, marginTop: 28 }}>
          <Link className="btn quiet sm" href="/settings/templates">Templates</Link>
          <Link className="btn quiet sm" href="/settings/activity">Activity</Link>
          <Link className="btn quiet sm" href="/settings/outbox">Emails</Link>
        </p>
      </main>
    </>
  )
}
