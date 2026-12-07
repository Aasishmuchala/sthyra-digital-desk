// The top bar, as the approved mock-up draws it (design/project/Main.dc.html): the mark, 'Desk', the menu for the
// person's Level, then search, the notices chip and who is signed in. The mock-up has no way to reach your account,
// pick a design or sign out, which every page needs: the name links to /account, and two quiet buttons follow it.
// Server component; every page draws it first: <DeskBar user={user} current="projects" />.
import Link from 'next/link'
import { signOutAction } from '@/app/actions'
import { NoticeLink } from '@/app/notices/NoticeLink'
import { LEVELS_LABEL } from '@/lib/domain'
import type { User } from '@/lib/types'

function Mark({ href }: { href: string }) {
  return (
    <Link className="mark" href={href}>
      <img src="/wordmark.svg" alt="Sthyra Digital" />
    </Link>
  )
}

function SignOut() {
  return (
    <form action={signOutAction}>
      <button className="btn quiet sm" type="submit">
        Sign out
      </button>
    </form>
  )
}

export type Place = 'dashboard' | 'clients' | 'enquiries' | 'projects' | 'tasks' | 'team' | 'calendar' | 'settings' | 'templates' | 'search' | 'none'

// The search box's look, copied from the mock-up.
const SEARCH_STYLE = {
  width: 160,
  minHeight: 36,
  padding: '6px 12px',
  background: 'var(--well)',
  border: '1px solid var(--line)',
  borderRadius: 'var(--btn-r)',
  color: 'var(--ink)',
  fontFamily: 'var(--sans)',
  fontSize: 13,
} as const

/** The menu for a Level, in order. Clients and Enquiries are for Admin and Manager; Settings for Admin, Templates for Manager. */
export function navFor(level: User['level']): [Place, string, string][] {
  const staff = level === 'admin' || level === 'manager'
  const links: [Place, string, string][] = [['dashboard', '/dashboard', 'Dashboard']]
  if (staff) links.push(['clients', '/clients', 'Clients'], ['enquiries', '/enquiries', 'Enquiries'])
  links.push(['projects', '/projects', 'Projects'], ['tasks', '/tasks', 'Tasks'], ['team', '/team', 'Team'], ['calendar', '/calendar', 'Calendar'])
  if (level === 'admin') links.push(['settings', '/settings', 'Settings'])
  else if (level === 'manager') links.push(['templates', '/settings/templates', 'Templates'])
  return links
}

/** The bar on every page. `q` fills the search box (the search page passes what was searched for). */
export function DeskBar({ user, current, q }: { user: User; current: Place; q?: string }) {
  const staff = user.level === 'admin' || user.level === 'manager'
  return (
    <header className="bar">
      <Mark href="/dashboard" />
      <span className="side">Desk</span>
      <nav className="nav" aria-label="Main">
        {navFor(user.level).map(([key, href, label]) => (
          <Link key={key} href={href} aria-current={key === current ? 'page' : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="row" style={{ marginLeft: 'auto' }}>
        <form action="/search" method="get" role="search">
          <input
            type="search"
            name="q"
            defaultValue={q}
            aria-label={staff ? 'Search clients, projects and tasks' : 'Search projects and tasks'}
            placeholder="Search"
            style={SEARCH_STYLE}
          />
        </form>
        <NoticeLink user={user} />
        <Link className="who" href="/account" title="Your account" style={{ marginLeft: 0 }}>
          {user.name} · {LEVELS_LABEL[user.level]}
        </Link>
        <Link className="btn quiet sm" href="/design">
          Design
        </Link>
        <SignOut />
      </div>
    </header>
  )
}
