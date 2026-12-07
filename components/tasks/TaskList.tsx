// The list view: the same tasks as a table, one row each, in due order. A task's name opens its panel.
import Link from 'next/link'
import { PriorityChip, TaskStateChip } from '@/components/ui/Chips'
import { Empty } from '@/components/ui/Empty'
import type { Card } from './types'

export function TaskList({ cards }: { cards: Card[] }) {
  if (cards.length === 0) return <Empty>No tasks match these filters.</Empty>
  return (
    <div className="scroll" style={{ marginTop: 12 }}>
      <table className="tbl" aria-label="Tasks" style={{ minWidth: 820 }}>
        <thead>
          <tr>
            <th scope="col">Task</th>
            <th scope="col">Assignee</th>
            <th scope="col">Due</th>
            <th scope="col">Priority</th>
            <th scope="col">State</th>
          </tr>
        </thead>
        <tbody>
          {cards.map((c) => (
            <tr key={c.id}>
              <td>
                <Link href={c.href}><b>{c.title}</b></Link>
                <span className="sub">
                  <span className="code">{c.projectCode}</span> · {c.category}
                  {c.parentTitle ? ` · Subtask of ${c.parentTitle}` : ''}
                  {c.blockedBy > 0 ? ` · Blocked by ${c.blockedBy}` : ''}
                </span>
              </td>
              <td>{c.assignee ?? <span className="small">No assignee</span>}</td>
              <td className={c.late ? 'late' : undefined}>{c.state === 'done' ? c.doneText : c.dueText}</td>
              <td><PriorityChip priority={c.priority} /></td>
              <td>
                <TaskStateChip state={c.state} />
                {c.state === 'in_review' && c.reviewer ? <span className="sub">Reviewer: {c.reviewer}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
