// The chip classes (components/ui/chipClass.ts): gold only for what the Client agreed or approved, red only for lateness.
import { describe, expect, it } from 'vitest'
import {
  clientStatusChipClass,
  delayedLabel,
  enquiryChipClass,
  kindChipClass,
  priorityChipClass,
  projectPriorityLabel,
  projectStatusChipClass,
  retainerChipClass,
  stateChipClass,
  taskStateChipClass,
} from '@/components/ui/chipClass'
import {
  CLIENT_STATUSES,
  DELIVERABLE_STATES,
  ENQUIRY_STAGES,
  PRIORITIES,
  PROJECT_STATUSES,
  RETAINER_STATUSES,
  TASK_STATES,
  WORKSTREAM_KINDS,
} from '@/lib/domain'

const words = (c: string) => c.split(/\s+/)

describe('Deliverable states', () => {
  it('Approved and Delivered are gold', () => {
    expect(stateChipClass('approved')).toBe('chip gold')
    expect(stateChipClass('delivered')).toBe('chip gold')
  })
  it('Changes requested, With client and Internal review are neither gold nor red', () => {
    for (const s of ['changes_requested', 'with_client', 'internal_review'] as const) {
      expect(words(stateChipClass(s)), s).not.toContain('gold')
      expect(words(stateChipClass(s)), s).not.toContain('risk')
    }
  })
  it('only Approved and Delivered are gold; none is red', () => {
    for (const s of DELIVERABLE_STATES) {
      expect(words(stateChipClass(s)).includes('gold'), s).toBe(s === 'approved' || s === 'delivered')
      expect(words(stateChipClass(s)), s).not.toContain('risk')
      expect(words(stateChipClass(s))[0], s).toBe('chip')
    }
  })
  it('Not started is muted, as on the Project page', () => {
    expect(stateChipClass('not_started')).toBe('chip mute')
    expect(stateChipClass('in_progress')).toBe('chip')
  })
})

describe('priorities', () => {
  it('Urgent is solid, High plain, Normal and Low muted', () => {
    expect(priorityChipClass('urgent')).toBe('chip solid')
    expect(priorityChipClass('high')).toBe('chip')
    expect(priorityChipClass('normal')).toBe('chip mute')
    expect(priorityChipClass('low')).toBe('chip mute')
  })
  it('no priority is gold or red', () => {
    for (const p of PRIORITIES) expect(words(priorityChipClass(p)).filter((w) => w === 'gold' || w === 'risk'), p).toEqual([])
  })
  it("a Project's priority is a chip only when it is not Normal, and says it is a priority", () => {
    expect(projectPriorityLabel('normal')).toBeNull()
    expect(projectPriorityLabel('urgent')).toBe('Urgent')
    expect(projectPriorityLabel('high')).toBe('High priority')
    expect(projectPriorityLabel('low')).toBe('Low priority')
  })
})

describe('Enquiry Stages', () => {
  it('Won is gold, Lost muted, New solid', () => {
    expect(enquiryChipClass('won')).toBe('chip gold')
    expect(enquiryChipClass('lost')).toBe('chip mute')
    expect(enquiryChipClass('new')).toBe('chip solid')
    expect(enquiryChipClass('discovery')).toBe('chip')
    expect(enquiryChipClass('proposal_sent')).toBe('chip')
  })
  it('only Won is gold; none is red', () => {
    for (const s of ENQUIRY_STAGES) {
      expect(words(enquiryChipClass(s)).includes('gold'), s).toBe(s === 'won')
      expect(words(enquiryChipClass(s)), s).not.toContain('risk')
    }
  })
})

describe('statuses and kinds', () => {
  it('Cancelled contains neither gold nor red', () => {
    expect(words(projectStatusChipClass('cancelled'))).not.toContain('gold')
    expect(words(projectStatusChipClass('cancelled'))).not.toContain('risk')
  })
  it('Active is a plain chip; Paused, Completed and Cancelled are muted', () => {
    expect(projectStatusChipClass('active')).toBe('chip')
    for (const s of ['paused', 'completed', 'cancelled'] as const) expect(projectStatusChipClass(s), s).toBe('chip mute')
  })
  it('no Project, Client or Retainer status, task state or kind is gold or red', () => {
    const all = [
      ...PROJECT_STATUSES.map(projectStatusChipClass),
      ...CLIENT_STATUSES.map(clientStatusChipClass),
      ...RETAINER_STATUSES.map(retainerChipClass),
      ...TASK_STATES.map(taskStateChipClass),
      ...WORKSTREAM_KINDS.map(kindChipClass),
    ]
    for (const c of all) expect(words(c).filter((w) => w === 'gold' || w === 'risk'), c).toEqual([])
  })
  it('Workstream kinds are muted', () => {
    expect(kindChipClass('fixed')).toBe('chip mute')
    expect(kindChipClass('retainer')).toBe('chip mute')
  })
})

describe('Delayed', () => {
  it('counts days in words', () => {
    expect(delayedLabel(2)).toBe('Delayed 2 days')
    expect(delayedLabel(1)).toBe('Delayed 1 day')
    expect(delayedLabel(0)).toBe('Delayed')
    expect(delayedLabel(null)).toBe('Delayed')
  })
})
