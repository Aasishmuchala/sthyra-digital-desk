// A "Notices (3)" link for the top bars. Server component: <NoticeLink user={user} />.
import Link from 'next/link'
import { unreadCount } from '@/lib/notify'
import type { User } from '@/lib/types'

export async function NoticeLink({ user }: { user: User }) {
  const n = await unreadCount(user.id)
  return (
    <Link className="btn quiet sm" href="/notices" aria-label={n > 0 ? `Notices, ${n} unread` : 'Notices'}>
      {n > 0 ? `Notices (${n})` : 'Notices'}
    </Link>
  )
}

export default NoticeLink
