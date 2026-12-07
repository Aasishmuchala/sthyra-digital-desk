// lib/templates-seed.ts against docs/templates.md: the test reads the file's own tables and compares.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CATEGORIES, CATEGORIES_LABEL, type Category } from '@/lib/domain'
import { parseDue } from '@/lib/duerules'
import { TEMPLATES } from '@/lib/templates-seed'
import { useTempDb } from './helpers/tempdb'

type Parsed = {
  kind: 'fixed' | 'retainer'
  stages: string[][]
  tasks: string[][]
  deliverables: string[][]
  milestones: string[][]
  first: string[][]
}

const LABEL_TO_CATEGORY = new Map<string, Category>(CATEGORIES.map((c) => [CATEGORIES_LABEL[c], c]))

function parseFile(): Map<Category, Parsed> {
  const text = readFileSync(join(__dirname, '..', '..', 'docs', 'templates.md'), 'utf8').split('\n')
  const out = new Map<Category, Parsed>()
  let cur: Parsed | null = null
  let table: keyof Omit<Parsed, 'kind'> | null = null
  for (let i = 0; i < text.length; i++) {
    const line = text[i]
    const h2 = /^## \d+\. (.+)$/.exec(line)
    if (h2) {
      const cat = LABEL_TO_CATEGORY.get(h2[1].trim())
      if (!cat) throw new Error(`Unknown Category heading: ${h2[1]}`)
      const next = text[i + 1]
      const kind = next.includes('Retainer by default.') ? 'retainer' : next.includes('Fixed-scope by default.') ? 'fixed' : null
      if (!kind) throw new Error(`No default kind under ${h2[1]}`)
      cur = { kind, stages: [], tasks: [], deliverables: [], milestones: [], first: [] }
      out.set(cat, cur)
      table = null
      continue
    }
    if (line.startsWith('## ')) {
      cur = null
      table = null
      continue
    }
    const h4 = /^#### (.+)$/.exec(line)
    if (h4 && cur) {
      const h = h4[1]
      table = h.startsWith('Stages')
        ? 'stages'
        : h.startsWith('Starter tasks')
          ? 'tasks'
          : /Deliverables/.test(h)
            ? 'deliverables'
            : /Milestones/.test(h)
              ? 'milestones'
              : h.startsWith('First Cycle only')
                ? 'first'
                : null
      continue
    }
    if (!cur || !table || !line.startsWith('|')) continue
    const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
    if (/^-+$/.test(cells[0])) continue
    if (['Stage', 'Task', 'Deliverable', 'Milestone'].includes(cells[0]) && i > 0 && text[i + 1]?.startsWith('|---')) continue
    cur[table].push(cells)
  }
  return out
}

let temp: { done: () => Promise<void> }
let db: typeof import('@/lib/db')
const file = parseFile()

beforeAll(async () => {
  temp = useTempDb('ddesk_utemplatesseed')
  db = await import('@/lib/db')
}, 120_000)

afterAll(async () => {
  await temp.done()
})

describe('the seed list', () => {
  it('has seven entries in CATEGORIES order', () => {
    expect(TEMPLATES.map((t) => t.category)).toEqual([...CATEGORIES])
    expect([...file.keys()].sort()).toEqual([...CATEGORIES].sort())
  })

  it('makes Social Media and Performance Marketing Retainers and the rest Fixed-scope, as the file says', () => {
    for (const t of TEMPLATES) expect(t.defaultKind, t.category).toBe(file.get(t.category)!.kind)
    expect(TEMPLATES.filter((t) => t.defaultKind === 'retainer').map((t) => t.category).sort()).toEqual([
      'performance_marketing',
      'social_media',
    ])
  })

  for (const category of CATEGORIES) {
    describe(category, () => {
      const t = () => TEMPLATES.find((x) => x.category === category)!
      const f = file.get(category)!

      it('has the Stages of the file, in order, with their words', () => {
        expect(t().stages.map((s) => [s.name, s.whatHappens, s.finishedWhen])).toEqual(f.stages)
      })

      it('has every Starter task, with Stage, title, Department and due rule', () => {
        const mine = t().tasks.filter((k) => !k.firstCycleOnly)
        expect(mine.length).toBe(f.tasks.length)
        expect(mine.map((k) => [k.stage, k.title, k.department])).toEqual(f.tasks.map((r) => [r[0], r[1], r[2].toLowerCase()]))
        expect(mine.map((k) => k.due)).toEqual(f.tasks.map((r) => parseDue(r[3], f.kind)))
        for (const k of mine) expect(k.due, k.title).not.toBe('invalid')
      })

      it('has every First Cycle only task, with no Stage', () => {
        const mine = t().tasks.filter((k) => k.firstCycleOnly)
        expect(mine.length).toBe(f.first.length)
        expect(mine.map((k) => [k.title, k.department])).toEqual(f.first.map((r) => [r[0], r[1].toLowerCase()]))
        for (const k of mine) {
          expect(k.stage).toBeNull()
          expect(k.due ?? null).toBeNull()
        }
      })

      it('has every Deliverable, with Stage, rounds and notes', () => {
        expect(t().deliverables.length).toBe(f.deliverables.length)
        expect(t().deliverables.map((d) => [d.name, d.madeIn, d.roundsAgreed, d.notes ?? ''])).toEqual(
          f.deliverables.map((r) => [r[0], r[1], Number(r[2]), r[3] ?? '']),
        )
      })

      it('has every Milestone, with the Stage it closes and its words', () => {
        expect(t().milestones.length).toBe(f.milestones.length)
        expect(t().milestones.map((m) => [m.name, m.closes ?? null, m.when])).toEqual(
          f.milestones.map((r) => [r[0], /^Closes (.+)$/.exec(r[1])?.[1] ?? null, r[1]]),
        )
      })

      it('names only its own Stages', () => {
        const names = new Set(t().stages.map((s) => s.name))
        for (const k of t().tasks) if (k.stage !== null) expect(names.has(k.stage), k.title).toBe(true)
        for (const d of t().deliverables) if (d.madeIn != null) expect(names.has(d.madeIn), d.name).toBe(true)
        for (const m of t().milestones) if (m.closes != null) expect(names.has(m.closes), m.name).toBe(true)
      })
    })
  }
})

describe('a fresh database', () => {
  it('holds the seven Templates with the same Stage counts', async () => {
    const rows = await db.all<{ category: string; default_kind: string; stages: number }>(
      `SELECT t.category, t.default_kind, (SELECT count(*)::int FROM template_stages s WHERE s.category = t.category) AS stages
       FROM templates t ORDER BY t.category`,
    )
    expect(rows.length).toBe(7)
    for (const r of rows) {
      const seed = TEMPLATES.find((x) => x.category === r.category)!
      expect(r.stages, r.category).toBe(seed.stages.length)
      expect(r.default_kind, r.category).toBe(seed.defaultKind)
    }
  })
})
