'use server'

import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import { now, run } from '@/lib/db'

/** Marks every notice of the signed-in person as read. */
export async function markAllRead(): Promise<void> {
  const user = await actionUser()
  if (!user) return
  await run('UPDATE notices SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now(), user.id)
  revalidatePath('/notices')
}
