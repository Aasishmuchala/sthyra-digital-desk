'use server'
import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import { run } from '@/lib/db'
import { getSetting, isTheme } from '@/lib/themes'
import type { Result } from '@/lib/types'

/** The signed-in person chooses their own design. */
export async function chooseMyDesign(themeId: string): Promise<Result> {
  const user = await actionUser()
  if (!user) return { ok: false, error: 'You cannot do that.' }
  if (!isTheme(themeId)) return { ok: false, error: 'That design does not exist.' }
  if ((await getSetting('design_mode', 'each')) === 'one') return { ok: false, error: 'The studio has chosen one design for everyone.' }
  if (user.level === 'client' && (await getSetting('client_theme', 'same')) !== 'same') return { ok: false, error: 'The studio has set the design for clients.' }
  await run('UPDATE users SET theme = ? WHERE id = ?', themeId, user.id)
  revalidatePath('/', 'layout')
  return { ok: true, data: null }
}
