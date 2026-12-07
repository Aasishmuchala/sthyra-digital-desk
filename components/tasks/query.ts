// The Tasks screen's address: its filters live in the query so a view can be linked, and every link on the screen
// keeps the ones in force. Pure: the page, the board and the panel all use it.
//   tasksHref(q, { t: id })        // '/tasks?due=overdue&t=…' (the panel over the same view)
//   tasksHref(q, { t: '' })        // the same view, panel closed ('' drops a key)
// `who`: 'me', 'all' (everyone) or a user id; absent means everyone, or 'me' for a Member. `due`: 'overdue',
// 'today', 'week', 'soon' or 'all'; absent means 'soon' on the board and 'all' on the list. `view`: 'board' or 'list'.
// `archived`: '1' makes the list show only archived tasks; the board ignores it.
import { CATEGORIES, PRIORITIES, TASK_STATES, type Category, type Priority, type TaskState } from '@/lib/domain'

export const KEYS = ['who', 'project', 'category', 'state', 'priority', 'due', 'q', 'view', 'archived', 't', 'new'] as const
export type Key = (typeof KEYS)[number]
export type TaskQuery = Partial<Record<Key, string>>

export const DUES = ['overdue', 'today', 'week', 'soon', 'all'] as const
export type Due = (typeof DUES)[number]

/** The query as given, with unknown keys and empty values left out. */
export function readQuery(sp: Record<string, string | string[] | undefined>): TaskQuery {
  const q: TaskQuery = {}
  for (const k of KEYS) {
    const v = sp[k]
    const one = Array.isArray(v) ? v[0] : v
    if (typeof one === 'string' && one.trim() !== '') q[k] = one.trim()
  }
  return q
}

/** '/tasks?…' with `patch` laid over `q`; a key patched to '' is dropped. */
export function tasksHref(q: TaskQuery, patch: TaskQuery = {}, hash = ''): string {
  const p = new URLSearchParams()
  for (const k of KEYS) {
    const v = k in patch ? patch[k] : q[k]
    if (v) p.set(k, v)
  }
  const s = p.toString()
  return `/tasks${s ? `?${s}` : ''}${hash}`
}

export const asCategory = (v?: string): Category | undefined => ((CATEGORIES as readonly string[]).includes(v ?? '') ? (v as Category) : undefined)
export const asState = (v?: string): TaskState | undefined => ((TASK_STATES as readonly string[]).includes(v ?? '') ? (v as TaskState) : undefined)
export const asPriority = (v?: string): Priority | undefined => ((PRIORITIES as readonly string[]).includes(v ?? '') ? (v as Priority) : undefined)
export const asDue = (v?: string): Due | undefined => ((DUES as readonly string[]).includes(v ?? '') ? (v as Due) : undefined)
