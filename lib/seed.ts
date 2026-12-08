// The demo desk (DESK_DEMO=1): made once, on a new database, inside lib/schema.ts's locked transaction.
// The content is the sample world of the Stage 0 mock-ups (.router/screens-spec.md). Its "today" is Monday 7 Dec 2026;
// every date here is written in that world and moved by (real today - 7 Dec), so "overdue", "due today" and "sent 6 days
// ago" stay true whenever the desk is made. Writes through the transaction it is given, so it cannot import lib/db.ts.
// Every person gets a random password, written to <data>/accounts.json (mode 0600) when that folder can be written,
// and never printed.
import type postgres from 'postgres'
import { createHash, randomBytes, randomInt, scryptSync } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { addDays, daysBetween, today } from './format'

type Row = Record<string, string | number | null>
type State = 'not_started' | 'in_progress' | 'internal_review' | 'with_client' | 'changes_requested' | 'approved' | 'delivered'

const id = () => randomBytes(9).toString('base64url')
const SPEC_TODAY = '2026-12-07'
/** The latest time of day of any of today's rows below (India time). T() refuses a later one, so this stays true. */
const TODAY_LATEST = '10:05'

function hash(password: string): string {
  const salt = randomBytes(16)
  return `s1$${salt.toString('hex')}$${scryptSync(password, salt, 32).toString('hex')}`
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
function password(): string {
  let s = ''
  for (let i = 0; i < 20; i++) s += LETTERS[randomInt(LETTERS.length)]
  return s
}

const STAGES: Record<string, string[]> = {
  branding_strategy: ['Onboarding', 'Research', 'Insights', 'Positioning', 'Messaging', 'Handover'],
  branding: ['Onboarding', 'Discovery', 'Concepts', 'Refinement', 'Guidelines', 'Handover'],
  website: ['Onboarding', 'Discovery', 'Wireframes', 'Design', 'Development', 'QA', 'Launch'],
  campaigns: ['Onboarding', 'Concept', 'Production', 'Launch', 'Live', 'Reporting'],
  brand_experience: ['Onboarding', 'Journey mapping', 'Concepts', 'Design', 'Prototype', 'Handover'],
  social_media: ['Planning', 'Production', 'Scheduling', 'Publishing', 'Reporting'],
  performance_marketing: ['Planning', 'Setup', 'Live', 'Optimisation', 'Reporting'],
}

export async function seed(sql: postgres.TransactionSql): Promise<void> {
  const TODAY = today()
  /** A date of the sample world, moved to the real today. */
  const D = (spec: string) => addDays(TODAY, daysBetween(SPEC_TODAY, spec))
  // Today's rows run from midnight to TODAY_LATEST. A desk made earlier in the day than that would show them "later
  // today": then today's part of the day is squeezed, in the same order, into the time between midnight and a minute
  // ago (into the two minutes before that when the day is not yet two minutes old). Made later in the day, nothing moves.
  const NOW = Date.now()
  const dayStart = new Date(`${TODAY}T00:00:00+05:30`).getTime()
  const latest = new Date(`${TODAY}T${TODAY_LATEST}:00+05:30`).getTime()
  const hi = NOW - 60_000
  const lo = hi - dayStart >= 60_000 ? dayStart : NOW - 120_000
  const squeeze = latest < hi ? null : (ms: number) => Math.floor(lo + ((ms - dayStart) * (hi - lo)) / (latest - dayStart))
  /** A moment of the sample world, as ISO: today's are squeezed as above, every other day's is left as it is. */
  const at = (ms: number) => {
    if (ms >= dayStart && ms < dayStart + 86_400_000) {
      if (ms > latest) throw new Error(`A row of today is later than TODAY_LATEST (${TODAY_LATEST}): move TODAY_LATEST.`)
      if (squeeze) return new Date(squeeze(ms)).toISOString()
    }
    return new Date(ms).toISOString()
  }
  /** A time on a sample-world date (India time), as ISO; never later than now for a row of today. */
  const T = (spec: string, hhmm: string) => at(new Date(`${D(spec)}T${hhmm}:00+05:30`).getTime())

  // Column names below are fixed in this file; every value goes in as a parameter.
  const put = async (table: string, row: Row): Promise<string> => {
    const keys = Object.keys(row)
    const marks = keys.map((_, i) => `$${i + 1}`).join(', ')
    await sql.unsafe(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${marks})`, keys.map((k) => row[k]) as never[])
    return String(row.id ?? '')
  }

  const dataDir = process.env.DESK_DATA_DIR ? process.env.DESK_DATA_DIR : join(process.cwd(), '.data')
  const accounts: { name: string; email: string; level: string; password: string }[] = []

  // ---------------------------------------------------------------- people
  const P: Record<string, string> = {}
  const LEVEL: Record<string, string> = {}
  const person = async (name: string, level: string, job: string, departments: string[], invited = false): Promise<void> => {
    const email = `${name.split(' ')[0].toLowerCase()}@sthyradigital.example`
    const uid = id()
    P[name] = uid
    LEVEL[name] = level
    let pw: string
    if (invited) pw = randomBytes(24).toString('base64url') // never shown or kept: she chooses her own from the invite
    else {
      pw = password()
      accounts.push({ name, email, level, password: pw })
    }
    await put('users', {
      id: uid, email, name, level, job, password_hash: hash(pw), created_at: T('2026-09-01', '10:00'),
      password_changed_at: invited ? null : T('2026-09-01', '10:00'),
    })
    for (const dep of departments) await put('user_departments', { user_id: uid, department: dep })
  }
  await person('Ishaan Rao', 'admin', 'Founder', [])
  await person('Meera Pillai', 'manager', 'Marketing manager', ['marketing'])
  await person('Kabir Sethi', 'manager', 'Creative director', ['creative'])
  await person('Ananya Iyer', 'member', 'Designer', ['creative'])
  await person('Nikhil Verma', 'member', 'Developer', ['development'])
  await person('Tara Menon', 'member', 'Designer and strategist', ['creative', 'marketing'])
  await person('Rohan Das', 'member', 'Designer', ['creative'])
  await person('Dev Malhotra', 'member', 'Performance marketer', ['marketing'])
  await person('Farah Khan', 'member', 'Social media manager', ['marketing'])
  await person('Zoya Fernandes', 'member', 'Freelance illustrator', ['creative'])
  await person('Aditi Bose', 'member', 'Developer', ['development'], true)
  {
    // Aditi's invite, sent two days ago and not yet used (the same shape lib/notify/tokens.ts writes).
    const token = randomBytes(32).toString('base64url')
    await put('reset_tokens', {
      id: createHash('sha256').update(token).digest('hex'), user_id: P['Aditi Bose'], kind: 'invite',
      created_at: T('2026-12-05', '11:00'), expires_at: T('2026-12-12', '11:00'), used_at: null,
    })
  }
  await put('settings', { key: 'studio_theme', value: 'lavender' })
  await put('counters', { key: 'project-26', n: 15 })

  // ---------------------------------------------------------------- clients and Contacts
  const C: Record<string, string> = {}
  const PRIMARY: Record<string, string> = {}
  const client = async (name: string, sector: string, city: string, created: string, contacts: [string, string][]): Promise<void> => {
    const cid = id()
    C[name] = cid
    await put('clients', { id: cid, name, industry: sector, city, created_by: P['Ishaan Rao'], created_at: T(created, '10:00') })
    const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '')
    for (const [i, [cname, title]] of contacts.entries()) {
      const first = cname.replace(/^Dr\.\s*/, '').split(' ')[0].toLowerCase()
      const kid = id()
      if (i === 0) PRIMARY[name] = kid
      await put('contacts', {
        id: kid, client_id: cid, name: cname, title, email: `${first}@${slug}.example`, is_primary: i === 0 ? 1 : 0,
        created_at: T(created, '10:00'),
      })
    }
  }
  await client('Northlight Clinics', 'Healthcare', 'Bengaluru', '2026-05-18', [['Dr. Shalini Kamath', 'Director'], ['Arvind Bhat', 'Operations head']])
  await client('Aranya Living', 'Home furnishings', 'Bengaluru', '2026-09-14', [['Vikram Nair', 'Founder'], ['Sana Kapoor', 'Marketing lead']])
  await client('Meridian Cowork', 'Co-working', 'Hyderabad', '2026-06-10', [['Priya Deshmukh', 'Marketing manager']])
  await client('Indus Freight', 'Logistics', 'Mumbai', '2026-10-12', [['Rajat Oberoi', 'CFO']])
  await client('Kokum Kitchens', 'Restaurants', 'Pune', '2026-09-30', [['Naina Shetty', 'Co-founder']])
  await client('Tessera Tiles', 'Building materials', 'Ahmedabad', '2026-11-10', [['Harish Agarwal', 'Marketing head']])
  await client('Lumen Opticals', 'Retail', 'Chennai', '2026-08-20', [['Joseph Mathew', 'Owner']])
  await client('Halcyon Hotels', 'Hospitality', 'Kochi', '2026-12-05', [['Anjali Menon', 'General manager']])
  await client('Banyan Schools', 'Education', 'Chennai', '2026-11-26', [['Suresh Raman', 'Trustee']])
  await client('Loom & Leaf', 'Apparel', 'Jaipur', '2026-11-18', [['Ira Singhania', 'Founder']])
  await client('Saffron Finance', 'Financial services', 'Mumbai', '2026-11-24', [['Karan Mehta', 'Growth head']])
  await client('Vayu Air Purifiers', 'Consumer appliances', 'Delhi', '2026-07-20', [['Rhea Bansal', 'Brand manager']])
  await client('Cinder Coffee', 'Cafés', 'Bengaluru', '2026-09-08', [['Dhruv Hegde', 'Owner']])

  // ---------------------------------------------------------------- Enquiries
  const E: Record<string, string> = {}
  const enquiry = async (key: string, o: {
    client: string; title: string; cats: string[]; stage: string; value: number; monthly?: boolean; owner: string; received: string;
    note?: string; source?: string; proposal?: string; decided?: string; lost?: string
  }): Promise<void> => {
    const eid = id()
    E[key] = eid
    await put('enquiries', {
      id: eid, client_id: C[o.client], title: o.title, description: o.note ?? null, source: o.source ?? null, stage: o.stage,
      expected_value: o.value, expected_monthly: o.monthly ? 1 : 0, owner_id: P[o.owner], contact_id: PRIMARY[o.client],
      received_on: D(o.received), proposal_sent_on: o.proposal ? D(o.proposal) : null, decided_on: o.decided ? D(o.decided) : null,
      lost_reason: o.lost ?? null, created_by: P['Ishaan Rao'], created_at: T(o.received, '10:00'),
    })
    for (const c of o.cats) await put('enquiry_categories', { enquiry_id: eid, category: c })
  }
  await enquiry('halcyon', { client: 'Halcyon Hotels', title: 'New website and identity', cats: ['website', 'branding'], stage: 'new', value: 900000, owner: 'Ishaan Rao', received: '2026-12-05', source: 'Referral from Aranya Living', note: 'Added Sat 5 Dec. Came by referral from Aranya Living.' })
  await enquiry('banyan', { client: 'Banyan Schools', title: 'Positioning and website', cats: ['branding_strategy', 'website'], stage: 'discovery', value: 650000, owner: 'Meera Pillai', received: '2026-11-30', note: 'Discovery call on 9 Dec.' })
  await enquiry('loom', { client: 'Loom & Leaf', title: 'Monthly social media', cats: ['social_media'], stage: 'proposal_sent', value: 120000, monthly: true, owner: 'Kabir Sethi', received: '2026-11-24', proposal: '2026-12-01', note: 'Proposal sent 1 Dec.' })
  await enquiry('saffron', { client: 'Saffron Finance', title: 'Lead generation ads', cats: ['performance_marketing'], stage: 'proposal_sent', value: 200000, monthly: true, owner: 'Meera Pillai', received: '2026-11-27', proposal: '2026-12-03', note: 'Proposal sent 3 Dec.' })
  await enquiry('tessera', { client: 'Tessera Tiles', title: 'Festive campaign', cats: ['campaigns'], stage: 'won', value: 450000, owner: 'Meera Pillai', received: '2026-11-12', proposal: '2026-11-20', decided: '2026-11-28', note: 'Became Project SD-26-015.' })
  await enquiry('indus', { client: 'Indus Freight', title: 'Investor site', cats: ['website'], stage: 'won', value: 550000, owner: 'Kabir Sethi', received: '2026-10-12', proposal: '2026-10-20', decided: '2026-10-30', note: 'Became Project SD-26-013.' })
  await enquiry('northlight-app', { client: 'Northlight Clinics', title: 'Patient app design', cats: ['brand_experience'], stage: 'lost', value: 800000, owner: 'Meera Pillai', received: '2026-10-28', proposal: '2026-11-08', decided: '2026-11-20', lost: 'Budget moved to next year.' })
  await enquiry('vayu-diwali', { client: 'Vayu Air Purifiers', title: 'Diwali campaign', cats: ['campaigns'], stage: 'lost', value: 500000, owner: 'Kabir Sethi', received: '2026-09-20', proposal: '2026-09-30', decided: '2026-10-09', lost: 'They ran it in-house.' })

  // ---------------------------------------------------------------- Projects
  const PR: Record<string, string> = {}
  const MANAGER: Record<string, string> = {}
  const CLIENT_OF: Record<string, string> = {}
  const project = async (code: string, o: {
    name: string; client: string; status: string; manager: string; value: number; monthly?: boolean; start: string; cats: string[];
    changed?: string; note?: string; enquiry?: string; members: string[]
    brief?: string; objectives?: string; scope?: string; assumptions?: string
  }): Promise<void> => {
    const pid = id()
    PR[code] = pid
    MANAGER[code] = o.manager
    CLIENT_OF[code] = C[o.client]
    let eid = o.enquiry ? E[o.enquiry] : ''
    if (!eid) {
      // The Won Enquiry behind the Project: same title, decided on the start date.
      eid = id()
      await put('enquiries', {
        id: eid, client_id: C[o.client], title: o.name, stage: 'won', expected_value: o.value, expected_monthly: o.monthly ? 1 : 0,
        owner_id: P[o.manager], contact_id: PRIMARY[o.client], received_on: D(addDays(o.start, -7)), decided_on: D(o.start),
        created_by: P['Ishaan Rao'], created_at: T(addDays(o.start, -7), '10:00'),
      })
      for (const c of o.cats) await put('enquiry_categories', { enquiry_id: eid, category: c })
    }
    await put('projects', {
      id: pid, client_id: C[o.client], enquiry_id: eid, code, name: o.name, status: o.status, owner_id: P[o.manager],
      start_on: D(o.start), agreed_value: o.value, agreed_monthly: o.monthly ? 1 : 0,
      status_changed_on: o.changed ? D(o.changed) : null, status_note: o.note ?? null,
      brief: o.brief ?? null, objectives: o.objectives ?? null, scope: o.scope ?? null, assumptions: o.assumptions ?? null,
      created_by: P['Ishaan Rao'], created_at: T(o.start, '10:00'),
    })
    for (const m of new Set([o.manager, ...o.members])) {
      await put('project_members', { project_id: pid, user_id: P[m], added_by: P['Ishaan Rao'], added_at: T(o.start, '10:00') })
    }
    await put('project_contacts', { project_id: pid, contact_id: PRIMARY[o.client] })
  }
  await project('SD-26-009', { name: 'Northlight website', client: 'Northlight Clinics', status: 'active', manager: 'Meera Pillai', value: 750000, start: '2026-09-14', cats: ['website'], members: ['Nikhil Verma', 'Ananya Iyer', 'Tara Menon'], brief: 'A new website for Northlight Clinics: find a clinic, see who works there, ask for an appointment.' })
  await project('SD-26-011', { name: 'Brand and launch', client: 'Aranya Living', status: 'active', manager: 'Meera Pillai', value: 1400000, start: '2026-10-05', cats: ['branding_strategy', 'branding', 'website', 'social_media'], members: ['Ananya Iyer', 'Nikhil Verma', 'Tara Menon', 'Rohan Das', 'Farah Khan', 'Zoya Fernandes'],
    brief: 'Aranya Living sells home furnishings online and is opening its first stores. It needs a brand that can stand beside the established names, a website that carries the whole range, and a steady presence on social media from launch.',
    objectives: 'A brand identity the founders sign off before the stores are fitted out.\nA website that carries the full range and takes enquiries.\nSocial Media running every month once the brand is agreed.',
    scope: 'Branding Strategy, Branding and Website are Fixed-scope. Social Media is a Retainer, month by month. Each Deliverable has two Revision rounds; more is Out of scope and charged.',
    assumptions: 'Aranya supplies product photographs and prices. All copy is in English.',
  })
  await project('SD-26-012', { name: 'Meridian monthly marketing', client: 'Meridian Cowork', status: 'active', manager: 'Kabir Sethi', value: 210000, monthly: true, start: '2026-07-01', cats: ['social_media', 'performance_marketing'], members: ['Tara Menon', 'Dev Malhotra', 'Farah Khan'], brief: 'Social Media and Performance Marketing for Meridian Cowork, month by month, to fill desks at its spaces.' })
  await project('SD-26-013', { name: 'Indus investor site', client: 'Indus Freight', status: 'active', manager: 'Kabir Sethi', value: 550000, start: '2026-11-02', cats: ['website'], enquiry: 'indus', members: ['Nikhil Verma', 'Tara Menon'], brief: 'A site for the investors of Indus Freight: results, announcements and who to write to.' })
  await project('SD-26-014', { name: 'Kokum rebrand', client: 'Kokum Kitchens', status: 'active', manager: 'Kabir Sethi', value: 950000, start: '2026-10-19', cats: ['branding', 'brand_experience'], members: ['Ananya Iyer', 'Rohan Das', 'Tara Menon'], brief: 'A new identity for Kokum Kitchens and the look of its restaurants: menus, signage and packaging.' })
  await project('SD-26-015', { name: 'Festive campaign', client: 'Tessera Tiles', status: 'active', manager: 'Meera Pillai', value: 450000, start: '2026-11-30', cats: ['campaigns'], enquiry: 'tessera', members: ['Rohan Das', 'Tara Menon', 'Dev Malhotra', 'Farah Khan'], brief: 'A festive-season campaign for Tessera Tiles: a film, outdoor and social media.' })
  await project('SD-26-010', { name: 'Lumen store experience', client: 'Lumen Opticals', status: 'paused', manager: 'Kabir Sethi', value: 500000, start: '2026-09-01', cats: ['brand_experience'], changed: '2026-11-12', note: 'The client moved its store fit-out to February.', members: [], brief: 'How a Lumen Opticals store feels to walk into: layout, signage and how a customer is greeted.' })
  await project('SD-26-004', { name: 'Northlight brand refresh', client: 'Northlight Clinics', status: 'completed', manager: 'Kabir Sethi', value: 380000, start: '2026-06-01', cats: ['branding'], changed: '2026-08-28', members: [], brief: 'A refreshed identity for Northlight Clinics, ahead of its new website.' })
  await project('SD-26-006', { name: 'Vayu launch film', client: 'Vayu Air Purifiers', status: 'completed', manager: 'Meera Pillai', value: 620000, start: '2026-08-01', cats: ['campaigns'], changed: '2026-10-16', members: [], brief: 'A launch film for a new range of Vayu air purifiers, with shorter cuts for social media.' })
  await project('SD-26-008', { name: 'Cinder packaging', client: 'Cinder Coffee', status: 'cancelled', manager: 'Kabir Sethi', value: 240000, start: '2026-09-15', cats: ['branding'], changed: '2026-11-03', members: [], brief: 'Packaging for a new range of Cinder Coffee beans.' })

  // ---------------------------------------------------------------- Workstreams, Stages, Cycles
  type Ws = { id: string; project: string; projectId: string; stage: Record<string, string>; cur: string; cycle: string | null }
  const W: Record<string, Ws> = {}
  const ws = async (key: string, code: string, category: string, o: {
    cur: string; curStart?: string; step?: number; retainer?: boolean; done?: string; blocked?: { at: string; reason: string }
    last?: boolean
  }): Promise<void> => {
    const wid = id()
    const names = STAGES[category]
    const idx = names.indexOf(o.cur)
    const projectRow = await sql.unsafe<{ start_on: string }[]>('SELECT start_on FROM projects WHERE id = $1', [PR[code]])
    const mgr = MANAGER[code]
    await put('workstreams', {
      id: wid, project_id: PR[code], category, kind: o.retainer ? 'retainer' : 'fixed', lead_id: P[mgr],
      start_on: projectRow[0].start_on, done_on: o.done ? D(o.done) : null,
      blocked_at: o.blocked ? T(o.blocked.at, '11:00') : null, blocked_reason: o.blocked ? o.blocked.reason : null,
      blocked_by: o.blocked ? P[mgr] : null, retainer_status: o.retainer ? 'running' : null,
      sort: Object.values(W).filter((w) => w.project === code).length, created_at: T('2026-09-01', '10:00'),
    })
    const stage: Record<string, string> = {}
    for (const [i, name] of names.entries()) {
      const sid = id()
      stage[name] = sid
      const dated = !o.retainer && o.curStart !== undefined && i <= idx
      const step = o.step ?? 7
      const startOf = (n: number) => D(addDays(o.curStart ?? SPEC_TODAY, -(idx - n) * step))
      await put('workstream_stages', {
        id: sid, workstream_id: wid, name, sort: i, started_on: dated ? startOf(i) : null,
        finished_on: dated ? (i < idx ? startOf(i + 1) : o.done ? D(o.done) : null) : null, created_at: T('2026-09-01', '10:00'),
      })
    }
    let cycle: string | null = null
    if (o.retainer) {
      const now = new Date(`${TODAY}T00:00:00Z`)
      const mk = (offset: number) => {
        const a = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
        const b = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset + 1, 0))
        return { month: a.toISOString().slice(0, 7), from: a.toISOString().slice(0, 10), to: b.toISOString().slice(0, 10) }
      }
      if (o.last) {
        const m = mk(-1)
        const lastId = id()
        await put('cycles', { id: lastId, workstream_id: wid, month: m.month, starts_on: m.from, ends_on: m.to, stage_id: stage[names[names.length - 1]], made_by: 'job', created_at: `${m.from}T00:30:00.000Z` })
        W[`${key}-last`] = { id: wid, project: code, projectId: PR[code], stage, cur: names[names.length - 1], cycle: lastId }
      }
      const m = mk(0)
      cycle = id()
      await put('cycles', { id: cycle, workstream_id: wid, month: m.month, starts_on: m.from, ends_on: m.to, stage_id: stage[o.cur], made_by: 'job', created_at: `${m.from}T00:30:00.000Z` })
    } else {
      await sql.unsafe('UPDATE workstreams SET stage_id = $1 WHERE id = $2', [stage[o.cur], wid])
    }
    W[key] = { id: wid, project: code, projectId: PR[code], stage, cur: o.cur, cycle }
  }
  await ws('009w', 'SD-26-009', 'website', { cur: 'QA', curStart: '2026-11-30', step: 12 })
  await ws('011bs', 'SD-26-011', 'branding_strategy', { cur: 'Handover', curStart: '2026-11-25', step: 10 })
  await ws('011b', 'SD-26-011', 'branding', { cur: 'Concepts', curStart: '2026-11-20', step: 14 })
  await ws('011w', 'SD-26-011', 'website', { cur: 'Design', curStart: '2026-12-07', step: 12 })
  await ws('011sm', 'SD-26-011', 'social_media', { cur: 'Production', retainer: true })
  await ws('012sm', 'SD-26-012', 'social_media', { cur: 'Production', retainer: true })
  await ws('012pm', 'SD-26-012', 'performance_marketing', { cur: 'Setup', retainer: true, last: true })
  await ws('013w', 'SD-26-013', 'website', { cur: 'Development', curStart: '2026-11-25', step: 5 })
  await ws('014b', 'SD-26-014', 'branding', { cur: 'Guidelines', curStart: '2026-12-01', step: 10 })
  await ws('014be', 'SD-26-014', 'brand_experience', { cur: 'Concepts', curStart: '2026-11-20', step: 10 })
  await ws('015c', 'SD-26-015', 'campaigns', { cur: 'Production', curStart: '2026-12-02', step: 1, blocked: { at: '2026-12-02', reason: 'Waiting for product photographs from the client' } })
  await ws('010be', 'SD-26-010', 'brand_experience', { cur: 'Concepts', curStart: '2026-10-20', step: 14 })
  await ws('004b', 'SD-26-004', 'branding', { cur: 'Handover', curStart: '2026-08-10', step: 10, done: '2026-08-28' })
  await ws('006c', 'SD-26-006', 'campaigns', { cur: 'Reporting', curStart: '2026-10-01', step: 12, done: '2026-10-16' })
  await ws('008b', 'SD-26-008', 'branding', { cur: 'Refinement', curStart: '2026-10-20', step: 10 })

  // ---------------------------------------------------------------- Milestones
  let msort = 0
  const milestone = async (key: string, name: string, due: string, closes: string, o: { cycle?: boolean; recurring?: boolean } = {}): Promise<void> => {
    const w = W[key]
    await put('milestones', {
      id: id(), workstream_id: w.id, cycle_id: o.cycle ? w.cycle : null, stage_id: w.stage[closes], name, due_on: D(due),
      recurring: o.recurring ? 1 : 0, sort: msort++, created_by: P[MANAGER[w.project]], created_at: T('2026-11-20', '10:00'),
    })
  }
  await milestone('009w', 'Website launch', '2026-12-03', 'Launch')
  await milestone('011b', 'Identity sign-off', '2026-12-09', 'Concepts')
  await milestone('011w', 'Designs to client', '2026-12-23', 'Design')
  await milestone('012sm', 'Batch 1 approved', '2026-12-10', 'Production', { cycle: true, recurring: true })
  await milestone('013w', 'Staging review', '2026-12-22', 'Development')
  await milestone('014b', 'Guidelines delivered', '2026-12-18', 'Guidelines')
  await milestone('015c', 'Campaign goes live', '2026-12-15', 'Launch')

  // ---------------------------------------------------------------- Deliverables and their history
  const DEL: Record<string, string> = {}
  let dsort = 0
  const deliverable = async (key: string, wkey: string, stage: string, name: string, state: State, o: {
    owner?: string; due?: string; used?: number; agreed?: number; changed?: [string, string]; recurring?: boolean; cycle?: boolean
  } = {}): Promise<void> => {
    const w = W[wkey]
    const did = id()
    DEL[key] = did
    const used = o.used ?? (state === 'approved' || state === 'delivered' ? 1 : 0)
    // The moment of the last change before any squeeze, so each earlier step is a whole day before it.
    const raw = o.changed ? new Date(`${D(o.changed[0])}T${o.changed[1]}:00+05:30`).getTime() : null
    const changed = raw === null ? null : at(raw)
    const actor = o.owner ?? MANAGER[w.project]
    await put('deliverables', {
      id: did, workstream_id: w.id, cycle_id: o.cycle ? w.cycle : null, stage_id: w.stage[stage], name, state, state_changed_at: changed,
      owner_id: P[o.owner ?? MANAGER[w.project]], due_on: o.due ? D(o.due) : null, rounds_agreed: o.agreed ?? 2, rounds_used: used,
      recurring: o.recurring ? 1 : 0, approved_on: state === 'approved' && o.changed ? D(o.changed[0]) : state === 'delivered' && o.changed ? D(addDays(o.changed[0], -1)) : null,
      delivered_on: state === 'delivered' && o.changed ? D(o.changed[0]) : null, sort: dsort++,
      created_by: P[MANAGER[w.project]], created_at: T('2026-11-01', '10:00'),
    })
    if (state === 'not_started' || !o.changed) return
    // The path the Deliverable took to its state; the last step is the state's own date, earlier steps a day apart.
    const steps: { to: string; round: number | null }[] = [{ to: 'in_progress', round: null }]
    if (state !== 'in_progress') steps.push({ to: 'internal_review', round: null })
    if (state !== 'in_progress' && state !== 'internal_review') {
      const r = Math.max(used, 1)
      for (let k = 1; k <= r; k++) {
        steps.push({ to: 'with_client', round: k })
        if (k < r) steps.push({ to: 'changes_requested', round: k })
      }
      if (state === 'changes_requested') steps.push({ to: 'changes_requested', round: r })
      if (state === 'approved' || state === 'delivered') steps.push({ to: 'approved', round: r })
      if (state === 'delivered') steps.push({ to: 'delivered', round: r })
    }
    for (const [i, s] of steps.entries()) {
      await put('deliverable_events', {
        id: id(), deliverable_id: did, at: at((raw as number) - (steps.length - 1 - i) * 86_400_000), user_id: P[actor], user_name: actor, from_state: i === 0 ? 'not_started' : steps[i - 1].to,
        to_state: s.to, round: s.round,
      })
    }
  }
  // SD-26-009 Website
  await deliverable('09-sitemap', '009w', 'Wireframes', 'Sitemap and wireframes', 'delivered', { owner: 'Ananya Iyer', changed: ['2026-10-22', '15:00'] })
  await deliverable('09-inner', '009w', 'Design', 'Inner page designs', 'approved', { owner: 'Ananya Iyer', changed: ['2026-11-24', '16:00'] })
  await deliverable('09-home', '009w', 'Design', 'Home page design', 'with_client', { owner: 'Ananya Iyer', used: 2, changed: ['2026-12-01', '12:00'] })
  await deliverable('09-build', '009w', 'Development', 'Website build', 'in_progress', { owner: 'Nikhil Verma', changed: ['2026-11-26', '10:00'] })
  await deliverable('09-launch', '009w', 'Launch', 'Launch checklist', 'not_started', { owner: 'Nikhil Verma' })
  // SD-26-011
  await deliverable('11-deck', '011bs', 'Handover', 'Brand strategy deck', 'approved', { owner: 'Tara Menon', changed: ['2026-12-04', '16:30'] })
  await deliverable('11-logo', '011b', 'Concepts', 'Logo options', 'with_client', { owner: 'Ananya Iyer', used: 1, changed: ['2026-12-04', '14:00'] })
  await deliverable('11-guide', '011b', 'Guidelines', 'Brand guidelines', 'in_progress', { owner: 'Ananya Iyer', due: '2026-12-05', changed: ['2026-11-23', '10:00'] })
  await deliverable('11-station', '011b', 'Guidelines', 'Stationery set', 'not_started', { owner: 'Ananya Iyer' })
  await deliverable('11-wire', '011w', 'Wireframes', 'Sitemap and wireframes', 'approved', { owner: 'Ananya Iyer', changed: ['2026-12-03', '17:00'] })
  await deliverable('11-home', '011w', 'Design', 'Home page design', 'in_progress', { owner: 'Ananya Iyer', changed: ['2026-12-07', '09:50'] })
  await deliverable('11-inner', '011w', 'Design', 'Inner page designs', 'not_started', { owner: 'Ananya Iyer' })
  await deliverable('11-cal', '011sm', 'Planning', 'December content calendar', 'approved', { owner: 'Farah Khan', changed: ['2026-11-27', '15:00'], recurring: true, cycle: true })
  await deliverable('11-reel3', '011sm', 'Production', 'Reel 03 edit', 'internal_review', { owner: 'Rohan Das', changed: ['2026-12-06', '18:00'], recurring: true, cycle: true })
  await deliverable('11-reel4', '011sm', 'Production', 'Reel 04', 'in_progress', { owner: 'Rohan Das', changed: ['2026-12-05', '11:00'], recurring: true, cycle: true })
  await deliverable('11-static2', '011sm', 'Production', 'Static posts, set 2', 'in_progress', { owner: 'Farah Khan', changed: ['2026-12-05', '12:00'], recurring: true, cycle: true })
  // SD-26-012
  await deliverable('12-cal', '012sm', 'Planning', 'Content calendar', 'approved', { owner: 'Tara Menon', changed: ['2026-11-27', '15:00'], recurring: true, cycle: true })
  await deliverable('12-static1', '012sm', 'Production', 'Static posts, set 1', 'with_client', { owner: 'Tara Menon', used: 1, changed: ['2026-12-06', '12:00'], recurring: true, cycle: true })
  await deliverable('12-plan', '012pm', 'Planning', 'Media plan', 'approved', { owner: 'Dev Malhotra', changed: ['2026-11-28', '15:00'], recurring: true, cycle: true })
  await deliverable('12-copy', '012pm', 'Setup', 'Landing page copy', 'internal_review', { owner: 'Tara Menon', changed: ['2026-12-07', '09:30'], recurring: true, cycle: true })
  await deliverable('12-nov', '012pm-last', 'Reporting', 'November performance report', 'delivered', { owner: 'Dev Malhotra', changed: ['2026-12-02', '17:00'], recurring: true, cycle: true })
  // SD-26-014
  await deliverable('14-logo', '014b', 'Refinement', 'Logo system', 'approved', { owner: 'Ananya Iyer', changed: ['2026-11-26', '16:00'] })
  await deliverable('14-menu', '014b', 'Guidelines', 'Menu system', 'changes_requested', { owner: 'Ananya Iyer', used: 3, agreed: 2, changed: ['2026-12-03', '15:00'] })
  await deliverable('14-guide', '014b', 'Guidelines', 'Guidelines draft', 'internal_review', { owner: 'Ananya Iyer', changed: ['2026-12-07', '09:15'] })
  await deliverable('14-pack', '014be', 'Concepts', 'Packaging concepts', 'with_client', { owner: 'Rohan Das', used: 1, changed: ['2026-12-07', '10:05'] })
  await deliverable('14-sign', '014be', 'Concepts', 'Store signage concepts', 'in_progress', { owner: 'Rohan Das', changed: ['2026-12-01', '11:00'] })
  // SD-26-015
  await deliverable('15-script', '015c', 'Concept', 'Film script', 'approved', { owner: 'Tara Menon', changed: ['2026-12-02', '17:30'] })
  await deliverable('15-visual', '015c', 'Production', 'Campaign key visual', 'with_client', { owner: 'Rohan Das', used: 1, changed: ['2026-12-05', '12:00'] })
  await deliverable('15-ads', '015c', 'Production', 'Social ad set', 'in_progress', { owner: 'Dev Malhotra', changed: ['2026-12-03', '11:00'] })

  // ---------------------------------------------------------------- working-file links (SD-26-011)
  const link = async (wkey: string, label: string, url: string): Promise<void> => {
    await put('links', { id: id(), project_id: PR['SD-26-011'], workstream_id: W[wkey].id, kind: 'working', label, url, added_by: P['Meera Pillai'], added_at: T('2026-11-15', '11:00') })
  }
  await link('011b', 'Figma: Aranya identity', 'https://www.figma.com/file/aranya-identity')
  await link('011bs', 'Google Drive: Aranya strategy', 'https://drive.google.com/drive/folders/aranya-strategy')
  await link('011w', 'Figma: Aranya website', 'https://www.figma.com/file/aranya-website')
  await link('011sm', 'Google Drive: Aranya social December', 'https://drive.google.com/drive/folders/aranya-social-december')

  // ---------------------------------------------------------------- Tasks
  let tsort = 0
  const TK: Record<string, string> = {}
  const task = async (key: string, o: {
    ws: string; title: string; who: string | null; due: string | null; pri?: string; state?: string; del?: string; rev?: string
    done?: string; parent?: string; created?: string; creator?: string; hours?: number; repeats?: boolean
  }): Promise<string> => {
    const w = W[o.ws]
    const state = o.state ?? 'todo'
    const tid = id()
    TK[key] = tid
    // Made ten days before it is due unless `created` says when, and never later than yesterday: a task due far
    // ahead was not made in the future.
    const tenBefore = addDays(o.due ?? SPEC_TODAY, -10)
    const made = o.created ?? (tenBefore < SPEC_TODAY ? tenBefore : addDays(SPEC_TODAY, -1))
    await put('tasks', {
      id: tid, project_id: w.projectId, workstream_id: w.id, cycle_id: w.cycle, stage_id: w.stage[w.cur],
      deliverable_id: o.del ? DEL[o.del] : null, parent_id: o.parent ? TK[o.parent] : null, title: o.title,
      assignee_id: o.who ? P[o.who] : null, reviewer_id: o.rev ? P[o.rev] : null, state, priority: o.pri ?? 'normal',
      due_on: o.due ? D(o.due) : null, estimate_hours: o.hours ?? null, recurring: o.repeats ? 1 : 0,
      done_at: state === 'done' ? T(o.done ?? o.due ?? SPEC_TODAY, '17:30') : null, sort: tsort++,
      created_by: P[o.creator ?? MANAGER[w.project]], created_at: T(made, '10:00'),
    })
    return tid
  }
  // The 22 of the task table
  await task('fix', { ws: '009w', title: 'Fix form validation on the enquiry page', who: 'Nikhil Verma', due: '2026-12-04', pri: 'high', state: 'in_progress', del: '09-build', created: '2026-11-30', creator: 'Meera Pillai', hours: 4 })
  await task('chase', { ws: '015c', title: 'Chase product photographs', who: 'Meera Pillai', due: '2026-12-05', pri: 'urgent', state: 'in_progress', created: '2026-12-02' })
  await task('export', { ws: '011b', title: 'Export logo files for review', who: 'Ananya Iyer', due: '2026-12-06', state: 'in_progress', del: '11-logo' })
  await task('adsets', { ws: '012pm', title: 'Set up December ad sets', who: 'Dev Malhotra', due: '2026-12-07', pri: 'high', state: 'in_progress' })
  await task('captions', { ws: '012sm', title: 'Write captions for week 2', who: 'Tara Menon', due: '2026-12-07' })
  await task('story', { ws: '011sm', title: 'Storyboard for reel 04', who: 'Rohan Das', due: '2026-12-07', state: 'in_progress', del: '11-reel4' })
  await task('cross', { ws: '009w', title: 'Cross-browser check on Safari and Firefox', who: 'Nikhil Verma', due: '2026-12-08', pri: 'high', created: '2026-11-30' })
  await task('typecolour', { ws: '011b', title: 'Finish the type and colour pages', who: 'Ananya Iyer', due: '2026-12-08', pri: 'high', state: 'in_progress', del: '11-guide' })
  await task('replies', { ws: '012sm', title: 'Community replies, week 1', who: 'Farah Khan', due: '2026-12-08', pri: 'low' })
  await task('schedule', { ws: '012sm', title: 'Schedule week 2 posts', who: 'Farah Khan', due: '2026-12-09' })
  await task('illus', { ws: '011b', title: 'Illustrations for the brand pattern', who: 'Zoya Fernandes', due: '2026-12-10', state: 'in_progress' })
  await task('homefirst', { ws: '011w', title: 'Home page design, first pass', who: 'Ananya Iyer', due: '2026-12-11', del: '11-home' })
  await task('investor', { ws: '013w', title: 'Build the investor relations pages', who: 'Nikhil Verma', due: '2026-12-12', state: 'in_progress' })
  await task('icons', { ws: '011w', title: 'Icon set for the website', who: 'Zoya Fernandes', due: '2026-12-14', pri: 'low' })
  await task('extra', { ws: '014b', title: 'Approve the extra-charge note for the menu system', who: 'Ishaan Rao', due: '2026-12-09', pri: 'high', del: '14-menu', creator: 'Kabir Sethi' })
  await task('reel3', { ws: '011sm', title: 'Reel 03 edit', who: 'Rohan Das', rev: 'Meera Pillai', due: '2026-12-08', state: 'in_review', del: '11-reel3' })
  await task('landing', { ws: '012pm', title: 'Landing page copy', who: 'Tara Menon', rev: 'Kabir Sethi', due: '2026-12-08', state: 'in_review', del: '12-copy' })
  await task('guidedraft', { ws: '014b', title: 'Guidelines draft', who: 'Ananya Iyer', rev: 'Kabir Sethi', due: '2026-12-09', pri: 'high', state: 'in_review', del: '14-guide' })
  await task('deckexp', { ws: '011bs', title: 'Brand strategy deck, final export', who: 'Tara Menon', due: '2026-12-04', state: 'done', del: '11-deck' })
  await task('wireDone', { ws: '011w', title: 'Wireframes for the Aranya website', who: 'Ananya Iyer', due: '2026-12-03', state: 'done', del: '11-wire' })
  await task('novrep', { ws: '012pm-last', title: 'November performance report', who: 'Dev Malhotra', due: '2026-12-02', state: 'done', del: '12-nov' })
  await task('script', { ws: '015c', title: 'Film script, final', who: 'Tara Menon', due: '2026-12-02', pri: 'high', state: 'done', del: '15-script' })

  // The task shown in detail: subtasks (one level), a block, comments
  await task('sub1', { ws: '009w', title: 'Phone number accepts 10 digits only', who: null, due: null, state: 'done', parent: 'fix', done: '2026-12-02', created: '2026-11-30' })
  await task('sub2', { ws: '009w', title: 'Show each error next to its field', who: null, due: null, state: 'done', parent: 'fix', done: '2026-12-03', created: '2026-11-30' })
  await task('sub3', { ws: '009w', title: 'Check the email format', who: null, due: null, parent: 'fix', created: '2026-11-30' })
  await task('sub4', { ws: '009w', title: 'Test on mobile Safari', who: null, due: null, parent: 'fix', created: '2026-11-30' })
  await put('task_blocks', { task_id: TK.cross, blocked_by_id: TK.fix })
  const comment = (author: string, at: [string, string], body: string) =>
    put('task_comments', { id: id(), task_id: TK.fix, author_id: P[author], body, created_at: T(at[0], at[1]) })
  await comment('Meera Pillai', ['2026-12-04', '16:10'], "Northlight's front desk says the form rejects landline numbers. Please allow them.")
  await comment('Nikhil Verma', ['2026-12-04', '17:25'], 'Understood. Landlines with an STD code will pass. Fix goes to staging on Monday.')
  await comment('Nikhil Verma', ['2026-12-07', '09:05'], 'On staging now. Two subtasks left.')

  // 37 further open tasks, all due after 14 Dec, titled from the starter tasks in docs/templates.md
  const more: [string, string, string, string][] = [
    ['Meera Pillai', '015c', 'Confirm bookings and dates with media partners', '2026-12-16'],
    ['Meera Pillai', '015c', 'Send files to each media partner', '2026-12-17'],
    ['Meera Pillai', '009w', 'Send the launch checklist to the Client', '2026-12-18'],
    ['Meera Pillai', '011bs', 'Brief our design team on the strategy', '2026-12-21'],
    ['Kabir Sethi', '014b', 'Review and send guidelines and stationery', '2026-12-18'],
    ['Kabir Sethi', '014b', 'Send the Finals to the Client', '2026-12-22'],
    ['Kabir Sethi', '013w', 'Send the staging link to the Client', '2026-12-21'],
    ['Kabir Sethi', '012pm', 'Send the media plan to the Client', '2026-12-28'],
    ['Ananya Iyer', '011b', 'Design the guidelines pages', '2026-12-16'],
    ['Ananya Iyer', '011b', 'Design the stationery set', '2026-12-17'],
    ['Ananya Iyer', '011w', 'Design the inner pages', '2026-12-22'],
    ['Ananya Iyer', '011w', 'Review and send the inner page designs', '2026-12-29'],
    ['Ananya Iyer', '014b', 'Export logo files in every format', '2026-12-28'],
    ['Ananya Iyer', '014b', "Walk the Client's team through the guidelines", '2027-01-05'],
    ['Ananya Iyer', '009w', 'Check forms, speed and page titles', '2026-12-17'],
    ['Nikhil Verma', '009w', 'Fix the bug list', '2026-12-18'],
    ['Nikhil Verma', '009w', 'Point the domain, set redirects and check analytics', '2026-12-22'],
    ['Nikhil Verma', '013w', 'Build the page templates', '2026-12-16'],
    ['Nikhil Verma', '013w', "Enter the Client's content", '2026-12-18'],
    ['Nikhil Verma', '013w', 'Fix the bug list', '2026-12-23'],
    ['Nikhil Verma', '011w', 'Set up staging and the theme', '2026-12-21'],
    ['Tara Menon', '012sm', 'Review the calendar internally', '2026-12-28'],
    ['Tara Menon', '012sm', 'Send the content calendar to the Client', '2026-12-29'],
    ['Tara Menon', '015c', 'Edit the campaign film', '2026-12-17'],
    ['Tara Menon', '015c', 'Make every size and language version, then review', '2026-12-22'],
    ['Tara Menon', '013w', 'Test on phones, tablets and main browsers', '2027-01-05'],
    ['Tara Menon', '014b', 'Write the guidelines copy', '2026-12-16'],
    ['Rohan Das', '011sm', 'Make batch 2 posts and reels (16th to month end)', '2026-12-16'],
    ['Rohan Das', '011sm', 'Review and send batch 2 to the Client', '2026-12-18'],
    ['Rohan Das', '015c', 'Send the campaign material to the Client', '2026-12-23'],
    ['Rohan Das', '014be', 'Make mock-ups of the strongest concepts', '2026-12-17'],
    ['Dev Malhotra', '015c', 'Set the ads and posts live', '2026-12-15'],
    ['Dev Malhotra', '012pm', "Review last month's results by platform", '2026-12-26'],
    ['Dev Malhotra', '012pm', 'Split the budget and set cost and volume targets', '2026-12-27'],
    ['Dev Malhotra', '012pm', 'Review the media plan internally', '2026-12-29'],
    ['Farah Khan', '012sm', 'Schedule batch 2', '2026-12-17'],
    ['Farah Khan', '012sm', 'Check every scheduled post against the calendar', '2026-12-18'],
  ]
  // In a Retainer's Cycle these come from the Template, so they repeat: the job copies them into the next Cycle.
  for (const [i, [who, wkey, title, due]] of more.entries()) await task(`more${i}`, { ws: wkey, title, who, due, repeats: !!W[wkey].cycle })

  // ---------------------------------------------------------------- Activity (the Dashboard's "Recent activity")
  // Each row is worded as the operation that makes it words its own (lib/workstreams.ts, lib/deliverables.ts,
  // lib/enquiries.ts, lib/people.ts, lib/projects.ts): a short `what`, a name or note in `detail`, the change in
  // old_value and new_value. A row on a Project carries the Project's Client; a row on an Enquiry the Enquiry's Client.
  const act = (who: string, when: [string, string], what: string, kind: string, o: {
    project?: string; client?: string; type?: string; subject?: string; from?: string; to?: string; detail?: string
  } = {}) =>
    put('activity', {
      id: id(), at: T(when[0], when[1]), user_id: P[who], user_name: who, level: LEVEL[who], what, detail: o.detail ?? null,
      project_id: o.project ? PR[o.project] : null, kind, subject_type: o.type ?? null, subject_id: o.subject ?? null,
      old_value: o.from ?? null, new_value: o.to ?? null,
      client_id: o.project ? CLIENT_OF[o.project] : o.client ? C[o.client] : null,
    })
  const moved = (who: string, when: [string, string], code: string, del: string, name: string, from: string, to: string) =>
    act(who, when, 'Moved a deliverable', 'deliverable_state', { project: code, type: 'deliverable', subject: DEL[del], from, to, detail: name })
  const enquiryMoved = (who: string, when: [string, string], key: string, client: string, title: string, from: string, to: string) =>
    act(who, when, 'Moved the enquiry', 'stage', { client, type: 'enquiry', subject: E[key], from, to, detail: title })
  const status = async (who: string, when: [string, string], code: string, from: string, to: string) => {
    const [row] = await sql.unsafe<{ status_note: string | null }[]>('SELECT status_note FROM projects WHERE id = $1', [PR[code]])
    await act(who, when, 'Changed the Project status', 'status', { project: code, type: 'project', subject: PR[code], from, to, detail: row.status_note ?? undefined })
  }
  await act('Meera Pillai', ['2026-12-07', '09:42'], 'Moved the Stage', 'stage', { project: 'SD-26-011', type: 'workstream', subject: W['011w'].id, from: 'Wireframes', to: 'Design', detail: 'Website' })
  await moved('Rohan Das', ['2026-12-07', '10:05'], 'SD-26-014', '14-pack', 'Packaging concepts', 'Internal review', 'With client')
  await moved('Tara Menon', ['2026-12-06', '12:00'], 'SD-26-012', '12-static1', 'Static posts, set 1', 'Internal review', 'With client')
  await act('Ishaan Rao', ['2026-12-05', '10:00'], 'Added an enquiry', 'other', { client: 'Halcyon Hotels', type: 'enquiry', subject: E.halcyon, detail: 'New website and identity' })
  await act('Ishaan Rao', ['2026-12-05', '11:00'], 'Added a person', 'other', { detail: 'Aditi Bose (aditi@sthyradigital.example), Member' })
  await moved('Rohan Das', ['2026-12-05', '12:00'], 'SD-26-015', '15-visual', 'Campaign key visual', 'Internal review', 'With client')
  await moved('Ananya Iyer', ['2026-12-04', '14:00'], 'SD-26-011', '11-logo', 'Logo options', 'Internal review', 'With client')
  await moved('Meera Pillai', ['2026-12-04', '16:30'], 'SD-26-011', '11-deck', 'Brand strategy deck', 'With client', 'Approved')
  await enquiryMoved('Meera Pillai', ['2026-12-04', '12:30'], 'banyan', 'Banyan Schools', 'Positioning and website', 'New', 'Discovery')
  await enquiryMoved('Meera Pillai', ['2026-12-03', '11:00'], 'saffron', 'Saffron Finance', 'Lead generation ads', 'Discovery', 'Proposal sent')
  await act('Meera Pillai', ['2026-12-02', '11:00'], 'Blocked the workstream', 'status', { project: 'SD-26-015', type: 'workstream', subject: W['015c'].id, from: 'clear', to: 'blocked', detail: 'Waiting for product photographs from the client' })
  await moved('Dev Malhotra', ['2026-12-02', '17:00'], 'SD-26-012', '12-nov', 'November performance report', 'Approved', 'Delivered')
  await enquiryMoved('Kabir Sethi', ['2026-12-01', '11:00'], 'loom', 'Loom & Leaf', 'Monthly social media', 'Discovery', 'Proposal sent')
  // Home page design went back to the client for round 2: its history has it come from Changes requested.
  await moved('Meera Pillai', ['2026-12-01', '12:00'], 'SD-26-009', '09-home', 'Home page design', 'Changes requested', 'With client')
  await status('Kabir Sethi', ['2026-11-12', '11:00'], 'SD-26-010', 'Active', 'Paused')
  await status('Kabir Sethi', ['2026-11-03', '12:00'], 'SD-26-008', 'Active', 'Cancelled')
  await act('Kabir Sethi', ['2026-10-30', '11:00'], 'Marked the enquiry Won', 'stage', { project: 'SD-26-013', client: 'Indus Freight', type: 'enquiry', subject: E.indus, from: 'Proposal sent', to: 'Won', detail: 'SD-26-013 Indus investor site' })
  await status('Meera Pillai', ['2026-10-16', '16:00'], 'SD-26-006', 'Active', 'Completed')

  // ---------------------------------------------------------------- sign-in details for the demo desk
  try {
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(dataDir, 'accounts.json'), JSON.stringify({ people: accounts }, null, 2), { mode: 0o600 })
  } catch {
    // A read-only folder (a hosted function): the demo desk still works; the details are just not written down.
  }
}
