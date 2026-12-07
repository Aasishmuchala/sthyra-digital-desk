// The top bar. Server component; import it in every page.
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

export type Place = 'dashboard' | 'clients' | 'enquiries' | 'projects' | 'tasks' | 'team' | 'calendar' | 'settings' | 'templates' | 'none'

/** The bar on every page. Clients and Enquiries are for Admin and Manager only; Settings for Admin, Templates for Manager. */
export function DeskBar({ user, current }: { user: User; current: Place }) {
  const links: [Place, string, string][] = [['dashboard', '/dashboard', 'Dashboard']]
  if (user.level === 'admin' || user.level === 'manager') {
    links.push(['clients', '/clients', 'Clients'], ['enquiries', '/enquiries', 'Enquiries'])
  }
  links.push(['projects', '/projects', 'Projects'], ['tasks', '/tasks', 'Tasks'], ['team', '/team', 'Team'], ['calendar', '/calendar', 'Calendar'])
  if (user.level === 'admin') links.push(['settings', '/settings', 'Settings'])
  else if (user.level === 'manager') links.push(['templates', '/settings/templates', 'Templates'])
  return (
    <header className="bar">
      <Mark href="/dashboard" />
      <span className="side">Digital</span>
      <nav className="nav" aria-label="Digital">
        {links.map(([key, href, label]) => (
          <Link key={key} href={href} aria-current={key === current ? 'page' : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <span className="who">
        {user.name} · {LEVELS_LABEL[user.level]}
      </span>
      <NoticeLink user={user} />
      <Link className="btn quiet sm" href="/design">
        Design
      </Link>
      <Link className="btn quiet sm" href="/account">
        Account
      </Link>
      <SignOut />
    </header>
  )
}
