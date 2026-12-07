// The test world every library test builds on: seven people, one Client with two Contacts, three Enquiries and two
// Projects. Call useTempDb() first, then `const w = await makeWorld()` once per database.
//   memberA is on Project A only, memberB on Project B only; outsider is a Member on no Project;
//   clientLevel has Level 'client'; inactive is a Member with active = 0.
//   Each Project has one Fixed-scope Workstream of three Stages (the first is current), one undated Milestone closing
//   the last Stage, one Deliverable owned by that Project's Member and one task assigned to that Member.
//   Enquiry `open` is at Proposal sent with an Expected value of 3640000; A's Agreed value is 4750000, B's 1830000.
// setTemplate() replaces one Category's Template rows.
import type { Category } from '@/lib/domain'
import type { TemplateSeed } from '@/lib/templates-seed'
import type { User } from '@/lib/types'
import { put } from './tempdb'

export type ProjectWorld = {
  id: string
  code: string
  enquiry: string
  /** The Project's one Member. */
  member: User
  workstream: string
  /** In order; the first is the Workstream's current Stage. */
  stages: [string, string, string]
  milestone: string
  deliverable: string
  task: string
}

export type World = {
  admin: User
  manager: User
  memberA: User
  memberB: User
  outsider: User
  clientLevel: User
  inactive: User
  client: string
  contacts: [string, string]
  enquiries: { wonA: string; wonB: string; open: string }
  A: ProjectWorld
  B: ProjectWorld
}

const AT = '2026-11-02T04:30:00.000Z'
const DAY = '2026-11-02'

export async function makeWorld(): Promise<World> {
  const { newId } = await import('@/lib/db')

  async function person(name: string, level: User['level'], opts: { active?: number; clientId?: string | null } = {}): Promise<User> {
    const user: User = {
      id: newId(),
      email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@world.test`,
      name,
      level,
      job: null,
      theme: 'lavender',
      active: opts.active ?? 1,
      client_id: opts.clientId ?? null,
    }
    await put('users', { ...user, password_hash: 'unusable', created_at: AT })
    return user
  }

  const admin = await person('Asha Admin', 'admin')
  const manager = await person('Meera Manager', 'manager')
  const memberA = await person('Arjun Member', 'member')
  const memberB = await person('Bela Member', 'member')
  const outsider = await person('Omar Outsider', 'member')
  const inactive = await person('Ivan Inactive', 'member', { active: 0 })

  const client = await put('clients', { id: newId(), name: 'Kaveri Estates', city: 'Bengaluru', owner_id: manager.id, created_by: manager.id, created_at: AT })
  const clientLevel = await person('Kiran Client', 'client', { clientId: client })
  const contacts: [string, string] = [
    await put('contacts', { id: newId(), client_id: client, name: 'Priya Kaveri', title: 'Marketing head', email: 'priya@kaveri.test', is_primary: 1, created_at: AT }),
    await put('contacts', { id: newId(), client_id: client, name: 'Rahul Iyer', title: 'Architect', organisation: 'Iyer Associates', created_at: AT }),
  ]

  async function enquiry(title: string, stage: string, value: number): Promise<string> {
    return put('enquiries', {
      id: newId(),
      client_id: client,
      title,
      stage,
      expected_value: value,
      expected_monthly: 0,
      owner_id: manager.id,
      contact_id: contacts[0],
      received_on: '2026-10-01',
      proposal_sent_on: '2026-10-10',
      decided_on: stage === 'won' ? '2026-10-20' : null,
      created_by: manager.id,
      created_at: AT,
    })
  }
  const enquiries = {
    wonA: await enquiry('Brand identity for Kaveri Heights', 'won', 4750000),
    wonB: await enquiry('Website for Kaveri Heights', 'won', 1830000),
    open: await enquiry('Launch campaign for Kaveri Gardens', 'proposal_sent', 3640000),
  }

  async function project(code: string, name: string, enquiryId: string, value: number, category: Category, member: User): Promise<ProjectWorld> {
    const id = await put('projects', {
      id: newId(),
      client_id: client,
      enquiry_id: enquiryId,
      code,
      name,
      status: 'active',
      owner_id: manager.id,
      start_on: DAY,
      agreed_value: value,
      agreed_monthly: 0,
      created_by: manager.id,
      created_at: AT,
    })
    await put('project_members', { project_id: id, user_id: member.id, added_by: manager.id, added_at: AT })
    const workstream = await put('workstreams', { id: newId(), project_id: id, category, kind: 'fixed', lead_id: manager.id, start_on: DAY, created_at: AT })
    const stages: [string, string, string] = [
      await put('workstream_stages', { id: newId(), workstream_id: workstream, name: 'Discovery', sort: 0, started_on: DAY, created_at: AT }),
      await put('workstream_stages', { id: newId(), workstream_id: workstream, name: 'Design', sort: 1, created_at: AT }),
      await put('workstream_stages', { id: newId(), workstream_id: workstream, name: 'Handover', sort: 2, created_at: AT }),
    ]
    const { run } = await import('@/lib/db')
    await run('UPDATE workstreams SET stage_id = ? WHERE id = ?', stages[0], workstream)
    const milestone = await put('milestones', { id: newId(), workstream_id: workstream, stage_id: stages[2], name: 'Handover signed off', created_by: manager.id, created_at: AT })
    const deliverable = await put('deliverables', {
      id: newId(),
      workstream_id: workstream,
      stage_id: stages[1],
      name: `${name}: first options`,
      owner_id: member.id,
      created_by: manager.id,
      created_at: AT,
    })
    const task = await put('tasks', {
      id: newId(),
      project_id: id,
      workstream_id: workstream,
      stage_id: stages[0],
      title: `Gather references for ${name}`,
      assignee_id: member.id,
      due_on: '2026-11-13',
      created_by: manager.id,
      created_at: AT,
    })
    return { id, code, enquiry: enquiryId, member, workstream, stages, milestone, deliverable, task }
  }
  const A = await project('SD-26-001', 'Kaveri Heights identity', enquiries.wonA, 4750000, 'branding', memberA)
  const B = await project('SD-26-002', 'Kaveri Heights website', enquiries.wonB, 1830000, 'website', memberB)
  await put('counters', { key: 'project-26', n: 2 })

  return { admin, manager, memberA, memberB, outsider, clientLevel, inactive, client, contacts, enquiries, A, B }
}

/** Replaces the Template of one Category with `seed` (its `category` is ignored): every Stage, task, Deliverable and
 * Milestone row of that Category is removed and written again. */
export async function setTemplate(category: Category, seed: TemplateSeed): Promise<void> {
  const { newId, now, run, tx } = await import('@/lib/db')
  await tx(async () => {
    for (const table of ['template_tasks', 'template_deliverables', 'template_milestones', 'template_stages']) {
      await run(`DELETE FROM ${table} WHERE category = ?`, category)
    }
    await run(
      `INSERT INTO templates (category, default_kind, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (category) DO UPDATE SET default_kind = EXCLUDED.default_kind, updated_at = EXCLUDED.updated_at`,
      category,
      seed.defaultKind,
      now(),
    )
    const stages = new Map<string, string>()
    for (const [i, s] of seed.stages.entries()) {
      const id = newId()
      stages.set(s.name, id)
      await run(
        'INSERT INTO template_stages (id, category, name, what_happens, finished_when, sort) VALUES (?, ?, ?, ?, ?, ?)',
        id, category, s.name, s.whatHappens ?? null, s.finishedWhen ?? null, i,
      )
    }
    const stageOf = (name: string | null | undefined): string | null => {
      if (name == null) return null
      const id = stages.get(name)
      if (!id) throw new Error(`setTemplate: no Stage named "${name}"`)
      return id
    }
    for (const [i, k] of seed.tasks.entries()) {
      await run(
        `INSERT INTO template_tasks (id, category, stage_id, title, due_rule, first_cycle_only, department, sort)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(), category, stageOf(k.stage), k.title, k.due ?? null, k.firstCycleOnly ? 1 : 0, k.department ?? null, i,
      )
    }
    for (const [i, d] of seed.deliverables.entries()) {
      await run(
        'INSERT INTO template_deliverables (id, category, name, description, stage_id, rounds_agreed, sort) VALUES (?, ?, ?, ?, ?, ?, ?)',
        newId(), category, d.name, d.notes ?? null, stageOf(d.madeIn), d.roundsAgreed ?? 2, i,
      )
    }
    for (const [i, m] of seed.milestones.entries()) {
      await run(
        'INSERT INTO template_milestones (id, category, name, stage_id, when_note, sort) VALUES (?, ?, ?, ?, ?, ?)',
        newId(), category, m.name, stageOf(m.closes), m.when ?? null, i,
      )
    }
  })
}
