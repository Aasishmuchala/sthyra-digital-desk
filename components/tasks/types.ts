// What the page hands the board for one card: plain words, worked out on the server from a TaskRow.
import type { Priority, TaskState } from '@/lib/domain'

export type Card = {
  id: string
  title: string
  state: TaskState
  priority: Priority
  projectCode: string
  /** The Category's label ('Social Media'). */
  category: string
  parentTitle: string | null
  assignee: string | null
  reviewer: string | null
  /** 'Due 8 Dec', 'Due today', '4 Dec · 3 days late', 'No due date'. */
  dueText: string
  late: boolean
  /** 'Done Fri 4 Dec'. */
  doneText: string
  blockedBy: number
  subtasksDone: number
  subtasksTotal: number
  canState: boolean
  /** The same view with this task's panel open. */
  href: string
}
