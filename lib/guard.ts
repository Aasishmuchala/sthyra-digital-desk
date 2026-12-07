// Who may see what. EVERY page and EVERY server action starts with one of these.
//   member:   their own work and the Projects they are on
//   manager:  every Client, Enquiry and Project; not /settings
//   admin:    everything
//   client:   cannot sign in yet (the client door comes back later)
// Which Projects a person may open is decided in lib/access.ts.
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { currentUser, mustChange } from './auth'
import type { Level } from './domain'
import type { User } from './types'

export function homeFor(level: Level): string {
  if (level === 'client') return '/sign-in'
  return '/dashboard'
}

/** Admins and managers see every Client, Enquiry and Project. */
export const seesAll = (u: User) => u.level === 'admin' || u.level === 'manager'

/** For pages: the signed-in person, who must hold one of `levels`. Others are sent to sign-in or to their own home. */
export async function requireUser(...levels: Level[]): Promise<User> {
  const user = await currentUser()
  if (!user) redirect('/sign-in')
  // Someone whose password was chosen for them picks their own before anything else.
  if (await mustChange(user)) {
    const path = (await headers()).get('x-desk-path') ?? ''
    if (!path.startsWith('/account')) redirect('/account?first=1')
  }
  if (levels.length > 0 && !levels.includes(user.level)) redirect(homeFor(user.level))
  return user
}

/** For server actions: the same check, but answers null instead of redirecting. Return an error when it is null. */
export async function actionUser(...levels: Level[]): Promise<User | null> {
  const user = await currentUser()
  if (!user) return null
  if (levels.length > 0 && !levels.includes(user.level)) return null
  // Until they have chosen their own password they can do nothing but that (the account actions use currentUser).
  if (await mustChange(user)) return null
  return user
}
