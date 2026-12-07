// The notices chip in the top bar: '3 notices', '1 notice', or a quiet 'Notices' when none is unread (so its name
// holds the count only when there is one). Server component: <NoticeLink user={user} />.
import Link from 'next/link'
import { unreadCount } from '@/lib/notify'
import type { User } from '@/lib/types'
import s from '@/components/ui/ui.module.css'

export async function NoticeLink({ user }: { user: User }) {
  const n = await unreadCount(user.id)
  return (
    <Link className={n > 0 ? `chip ${s.barChip}` : `chip mute ${s.barChip}`} href="/notices">
      {n > 0 ? `${n} ${n === 1 ? 'notice' : 'notices'}` : 'Notices'}
    </Link>
  )
}

export default NoticeLink
