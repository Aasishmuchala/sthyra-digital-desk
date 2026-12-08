// The words of an activity row (components/ui/activityText.ts): no database.
import { describe, expect, it } from 'vitest'
import { activityText } from '@/components/ui/activityText'
import type { ActivityRow } from '@/lib/activity'

const base: ActivityRow = {
  id: 'a1', at: '2026-12-05T10:00:00.000Z', user_name: 'Meera Pillai', what: 'Moved the Stage', detail: null, kind: 'stage',
  project_id: 'p1', project_code: 'SD-26-011', project_name: 'Brand and launch', client_id: 'c1', client_name: 'Aranya Living',
  subject_type: null, subject_id: null, subject_name: null, old_value: null, new_value: null,
}
const row = (o: Partial<ActivityRow>): ActivityRow => ({ ...base, ...o })

describe('activityText', () => {
  it('words a moved Stage', () => {
    const t = activityText(row({ detail: 'Website', subject_type: 'project_stage', subject_name: 'Website', old_value: 'Wireframes', new_value: 'Design' }))
    expect(t).toEqual({ who: 'Meera Pillai', did: 'moved the Stage', subject: 'Website', note: null, change: 'Wireframes → Design', where: 'Aranya Living · Brand and launch' })
  })
  it('keeps a note that differs from the subject', () => {
    const t = activityText(row({ what: 'Moved a deliverable', subject_type: 'deliverable', subject_name: 'Logo options', detail: 'Please check the colours', old_value: 'Internal review', new_value: 'With client' }))
    expect(t.subject).toBe('Logo options')
    expect(t.note).toBe('Please check the colours')
    expect(t.change).toBe('Internal review → With client')
  })
  it('drops a change whose new value is already a word of what', () => {
    const t = activityText(row({ what: 'Blocked the workstream', subject_type: 'workstream', subject_name: 'Campaigns', detail: 'Waiting for product photographs from the client', old_value: 'clear', new_value: 'blocked' }))
    expect(t.change).toBeNull()
    expect(t.note).toBe('Waiting for product photographs from the client')
    const won = activityText(row({ what: 'Marked the enquiry Won', subject_type: 'enquiry', subject_name: 'Indus investor site', detail: 'SD-26-013 Indus investor site', old_value: 'Proposal sent', new_value: 'Won' }))
    expect(won.change).toBeNull()
    expect(won.note).toBe('SD-26-013 Indus investor site')
  })
  it('matches whole words only', () => {
    expect(activityText(row({ old_value: 'Wireframes', new_value: 'Design' })).change).toBe('Wireframes → Design')
  })
  it('gives a Project status change no subject', () => {
    const t = activityText(row({ what: 'Changed the Project status', subject_type: 'project', old_value: 'Active', new_value: 'Paused' }))
    expect(t.subject).toBeNull()
    expect(t.note).toBeNull()
    expect(t.change).toBe('Active → Paused')
  })
  it('shows ISO days short and a missing side as none', () => {
    expect(activityText(row({ what: 'Changed the due date', subject_type: 'deliverable', old_value: '2026-12-05', new_value: '2026-12-12' })).change).toBe('5 Dec → 12 Dec')
    expect(activityText(row({ what: 'Changed the due date', old_value: null, new_value: '2026-12-12' })).change).toBe('none → 12 Dec')
  })
  it('leaves out a first value that only repeats the subject', () => {
    const t = activityText(row({ what: 'Added a workstream', subject_type: 'workstream', subject_name: 'Website', old_value: null, new_value: 'Website' }))
    expect(t.subject).toBe('Website')
    expect(t.change).toBeNull()
    expect(activityText(row({ what: 'Added a workstream', subject_type: 'workstream', subject_name: 'Website', old_value: 'Branding', new_value: 'Website' })).change).toBe('Branding → Website')
  })
  it('words a task’s move with the task named once and the two states', () => {
    const t = activityText(row({ what: 'Moved a task', kind: 'other', subject_type: 'task', subject_name: 'Icon set for the website', detail: 'Icon set for the website', old_value: 'To do', new_value: 'In progress' }))
    expect(t).toEqual({ who: 'Meera Pillai', did: 'moved a task', subject: 'Icon set for the website', note: null, change: 'To do → In progress', where: 'Aranya Living · Brand and launch' })
    expect(activityText(row({ what: 'Moved a task', kind: 'other', subject_type: 'task', subject_name: 'Icon set', detail: 'Icon set', old_value: 'In review', new_value: 'Done' })).change).toBe('In review → Done')
    // A task since taken out of the database: its title is still the subject, from the detail.
    expect(activityText(row({ what: 'Moved a task', kind: 'other', subject_type: 'task', subject_name: null, detail: 'Icon set', old_value: 'To do', new_value: 'Done' })).subject).toBe('Icon set')
  })
  it('reads Someone for a row with no user', () => {
    expect(activityText(row({ user_name: null })).who).toBe('Someone')
  })
  it('uses the detail as the subject when nothing else names it', () => {
    const t = activityText(row({ what: 'Added a person', detail: 'Aditi Bose (aditi@sthyradigital.example), Member', project_id: null, project_code: null, project_name: null, client_id: null, client_name: null }))
    expect(t.subject).toBe('Aditi Bose (aditi@sthyradigital.example), Member')
    expect(t.note).toBeNull()
    expect(t.where).toBeNull()
  })
  it('names an added Enquiry once', () => {
    const t = activityText(row({ what: 'Added an enquiry', subject_type: 'enquiry', subject_name: 'Indus investor site', detail: ' indus investor site ' }))
    expect(t.subject).toBe('Indus investor site')
    expect(t.note).toBeNull()
    expect(t.change).toBeNull()
  })
})
