// The Tasks screen's filters, all in the address. "Show", "Due" and "View" are links that keep every other filter;
// Project, Person, Category, Priority, State (in the List view) and the words are one GET form, which keeps the others
// in hidden fields.
import Link from 'next/link'
import { CATEGORIES, CATEGORIES_LABEL, PRIORITIES_LABEL, TASK_STATES, TASK_STATES_LABEL, type Priority } from '@/lib/domain'
import { FilterTabs } from '@/components/ui/FilterTabs'
import { tasksHref, type Due, type TaskQuery } from './query'
import s from './tasks.module.css'

const PRIORITY_ORDER: Priority[] = ['urgent', 'high', 'normal', 'low']

export function Filters({
  q,
  mine,
  personValue,
  due,
  dueByLabel,
  view,
  archived,
  projects,
  people,
}: {
  q: TaskQuery
  /** "My tasks" is in force. */
  mine: boolean
  /** The Person select's value: 'all' or a user id. */
  personValue: string
  due: Due
  /** 'Due by 14 Dec'. */
  dueByLabel: string
  view: 'board' | 'list'
  /** The list shows only archived tasks. */
  archived: boolean
  projects: { code: string; name: string }[]
  people: { id: string; name: string }[]
}) {
  const keep = (patch: TaskQuery) => tasksHref(q, { ...patch, t: '', new: '' })
  return (
    <>
      <div className={s.filters}>
        <FilterTabs
          label="Show"
          tabs={[
            { label: 'My tasks', href: keep({ who: 'me' }), current: mine },
            { label: 'Everyone', href: keep({ who: 'all' }), current: personValue === 'all' && !mine },
          ]}
        />
        <FilterTabs
          label="Due"
          tabs={[
            { label: 'Overdue', href: keep({ due: 'overdue' }), current: due === 'overdue' },
            { label: 'Today', href: keep({ due: 'today' }), current: due === 'today' },
            { label: dueByLabel, href: keep({ due: 'soon' }), current: due === 'soon' },
            { label: 'All', href: keep({ due: 'all' }), current: due === 'all' },
          ]}
        />
        <FilterTabs
          label="View"
          tabs={[
            { label: 'Board', href: keep({ view: 'board', archived: '' }), current: view === 'board' },
            { label: 'List', href: keep({ view: 'list' }), current: view === 'list' },
          ]}
        />
        {view === 'list' ? (
          <Link className={`textbtn ${s.archivedLink}`} href={keep({ archived: archived ? '' : '1' })}>
            {archived ? 'Hide archived' : 'Show archived'}
          </Link>
        ) : null}
      </div>

      <form method="get" action="/tasks" aria-label="Filter tasks" className={s.filters} style={{ marginTop: 18 }}>
        {q.due ? <input type="hidden" name="due" value={q.due} /> : null}
        {q.view ? <input type="hidden" name="view" value={q.view} /> : null}
        {q.state && view !== 'list' ? <input type="hidden" name="state" value={q.state} /> : null}
        {q.archived ? <input type="hidden" name="archived" value={q.archived} /> : null}
        <div className={`field ${s.wide}`}>
          <label htmlFor="f-project">Project</label>
          <select id="f-project" name="project" defaultValue={q.project ?? ''}>
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.code} value={p.code}>{p.code} · {p.name}</option>
            ))}
          </select>
        </div>
        <div className={`field ${s.narrow}`}>
          <label htmlFor="f-person">Person</label>
          <select id="f-person" name="who" defaultValue={personValue}>
            <option value="all">Anyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div className={`field ${s.narrow}`}>
          <label htmlFor="f-category">Category</label>
          <select id="f-category" name="category" defaultValue={q.category ?? ''}>
            <option value="">Any</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{CATEGORIES_LABEL[c]}</option>
            ))}
          </select>
        </div>
        <div className={`field ${s.narrow}`}>
          <label htmlFor="f-priority">Priority</label>
          <select id="f-priority" name="priority" defaultValue={q.priority ?? ''}>
            <option value="">Any</option>
            {PRIORITY_ORDER.map((p) => (
              <option key={p} value={p}>{PRIORITIES_LABEL[p]}</option>
            ))}
          </select>
        </div>
        {view === 'list' ? (
          <div className={`field ${s.narrow}`}>
            <label htmlFor="f-state">State</label>
            <select id="f-state" name="state" defaultValue={q.state ?? ''}>
              <option value="">All states</option>
              {TASK_STATES.map((x) => (
                <option key={x} value={x}>{TASK_STATES_LABEL[x]}</option>
              ))}
            </select>
          </div>
        ) : null}
        <div className={s.search}>
          <div className={`field ${s.wide}`}>
            <label htmlFor="f-q">Words in the task</label>
            <input id="f-q" name="q" type="search" placeholder="Search tasks" defaultValue={q.q ?? ''} />
          </div>
          <button type="submit" className="btn sm">Apply</button>
        </div>
      </form>
    </>
  )
}
