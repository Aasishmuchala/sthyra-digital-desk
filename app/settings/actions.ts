'use server'
import { revalidatePath } from 'next/cache'
import { actionUser } from '@/lib/guard'
import { run, tx } from '@/lib/db'
import * as people from '@/lib/people'
import { isTheme, setSetting } from '@/lib/themes'
import type { Department } from '@/lib/domain'
import type { Result } from '@/lib/types'

const NO: Result<never> = { ok: false, error: 'You cannot do that.' }
const done = <T,>(r: Result<T>): Result<T> => {
  if (r.ok) { revalidatePath('/settings'); revalidatePath('/', 'layout') }
  return r
}

export async function setDesignMode(mode: string): Promise<Result> {
  if (!(await actionUser('admin'))) return NO
  if (mode !== 'each' && mode !== 'one') return { ok: false, error: 'Choose one of the two options.' }
  await setSetting('design_mode', mode)
  return done({ ok: true, data: null })
}
export async function setStudioTheme(id: string): Promise<Result> {
  const me = await actionUser('admin')
  if (!me) return NO
  if (!isTheme(id)) return { ok: false, error: 'That design does not exist.' }
  // The studio design, and the admin's own design with it: otherwise, while each person picks their own, the
  // admin's screen keeps the design they chose earlier and the click looks as if it did nothing.
  await tx(async () => {
    await setSetting('studio_theme', id)
    await run('UPDATE users SET theme = ? WHERE id = ?', id, me.id)
  })
  return done({ ok: true, data: null })
}

export async function addPerson(input: { name: string; email: string; job: string; phone: string; level: string; departments: Department[] }): Promise<Result<{ link: string }>> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.addPerson(me, input))
}
export async function changeLevel(userId: string, level: string): Promise<Result> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.changeLevel(me, userId, level))
}
export async function setAccess(userId: string, on: boolean): Promise<Result> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.setAccess(me, userId, on))
}
export async function resetPassword(userId: string): Promise<Result<{ link: string }>> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.resetPassword(me, userId))
}
export async function setDepartments(userId: string, departments: Department[]): Promise<Result> {
  const me = await actionUser('admin')
  if (!me) return NO
  return done(await people.setDepartments(me, userId, departments))
}
