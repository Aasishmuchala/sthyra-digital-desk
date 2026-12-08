// The designs: every entry in lib/themes.ts has its CSS in app/globals.css (and the reverse), and every design stays
// readable. Reads the files as text; colours are checked where the CSS gives a plain hex value.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DEFAULT_THEME, THEMES, designCountWords, isTheme, schemeOf } from '@/lib/themes'

const css = readFileSync(fileURLToPath(new URL('../../app/globals.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The `--name: value` pairs inside a block's braces. */
function vars(body: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of body.split(';')) {
    const m = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(part)
    if (m) out[m[1]] = m[2]
  }
  return out
}
const base = vars(/(?:^|\n)\.pg \{([^}]*)\}/.exec(css)![1])
const blocks = new Map([...css.matchAll(/\.pg\[data-theme='([\w-]+)'\] \{([^}]*)\}/g)].map((m) => [m[1], vars(m[2])]))
/** Every variable of a design: the default design's, then its own on top. */
const design = (id: string) => ({ ...base, ...(blocks.get(id) ?? {}) })

// The first ten designs, as they were before the twelve were added. They are not changed to pass a check.
const FIRST_TEN = ['screening', 'glass', 'paper', 'daylight', 'graphite', 'blueprint', 'terracotta', 'forest', 'mono', 'dusk']

const hex = (v: string | undefined) => (v && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) ? v : null)
function rgb(h: string): number[] {
  const s = h.length === 4 ? [...h.slice(1)].map((c) => c + c).join('') : h.slice(1)
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16))
}
const linear = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
function luminance(h: string): number {
  const [r, g, b] = rgb(h).map(linear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** WCAG contrast ratio of two colours. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
/** How far apart two colours look: the distance in CIE Lab (ΔE 1976). About 2 is just noticeable; 20 is plainly different. */
function distance(a: string, b: string): number {
  const lab = (h: string) => {
    const [r, g, b2] = rgb(h).map(linear)
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
    const x = f((r * 0.4124 + g * 0.3576 + b2 * 0.1805) / 0.95047)
    const y = f(r * 0.2126 + g * 0.7152 + b2 * 0.0722)
    const z = f((r * 0.0193 + g * 0.1192 + b2 * 0.9505) / 1.08883)
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
  }
  const [p, q] = [lab(a), lab(b)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

describe('the list of designs and the CSS agree', () => {
  it('every design has its CSS, the first being the default .pg block', () => {
    expect(THEMES[0].id).toBe('screening')
    for (const t of THEMES.slice(1)) expect(blocks.has(t.id), `.pg[data-theme='${t.id}']`).toBe(true)
  })
  it('there is no CSS for a design that is not in the list', () => {
    const ids = new Set<string>(THEMES.map((t) => t.id))
    for (const id of blocks.keys()) expect(ids.has(id), `${id} is not in THEMES`).toBe(true)
    expect(blocks.has('screening')).toBe(false)
  })
  it('ids and names are unique; the first ten come first and in their order', () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length)
    expect(new Set(THEMES.map((t) => t.name)).size).toBe(THEMES.length)
    expect(THEMES.slice(0, 10).map((t) => t.id)).toEqual(FIRST_TEN)
    expect(THEMES.length).toBe(22)
  })
  it('the pages say how many there are in words', () => {
    expect(designCountWords()).toBe('Twenty-two')
    expect(designCountWords(10)).toBe('Ten')
    expect(designCountWords(30)).toBe('Thirty')
  })
})

describe.each(THEMES.map((t) => [t.id]))('the %s design is readable', (id) => {
  const v = design(id)
  const first = FIRST_TEN.includes(id)
  const room = hex(v['--room'])
  const pair = (a: string, b: string) => {
    const [x, y] = [hex(v[a]), hex(v[b])]
    return x && y ? contrast(x, y) : null
  }
  it('has a plain colour for its room, text and marks', () => {
    for (const k of ['--room', '--ink', '--ink2', '--ink3', '--gold', '--risk', '--accent', '--on-accent']) expect(hex(v[k]), k).not.toBeNull()
  })
  it('text on the room: --ink at least 7:1, --ink2 at least 4.5:1, --ink3 at least 4.5:1 (new designs)', () => {
    expect(room).not.toBeNull()
    expect(pair('--ink', '--room')).toBeGreaterThanOrEqual(7)
    expect(pair('--ink2', '--room')).toBeGreaterThanOrEqual(4.5)
    // The first ten keep their --ink3 as it was; it is not held to this.
    if (!first) expect(pair('--ink3', '--room')).toBeGreaterThanOrEqual(4.5)
  })
  it('text on the accent at least 4.5:1, and lateness red at least 3:1 on the room', () => {
    expect(pair('--on-accent', '--accent')).toBeGreaterThanOrEqual(4.5)
    expect(pair('--risk', '--room')).toBeGreaterThanOrEqual(3)
  })
  it('tells the browser whether it is a dark page or a light one, to match its room', () => {
    // The browser draws some parts itself: the calendar button of a date field, an empty tick box, a drop-down list,
    // the scroll bars. It draws them for a light page unless told otherwise, and on a dark room they do not show.
    expect(room).not.toBeNull()
    expect(schemeOf(id)).toBe(luminance(room!) < 0.18 ? 'dark' : 'light')
  })
  it('accent, gold (signed or approved) and red (late) are three clearly different colours', () => {
    const [a, g, r] = [hex(v['--accent'])!, hex(v['--gold'])!, hex(v['--risk'])!]
    // New designs: at least 30 apart. The first ten: at least 20 (Terracotta's clay accent sits 21 from its gold).
    const min = first ? 20 : 30
    expect(distance(a, g), 'accent and gold').toBeGreaterThanOrEqual(min)
    expect(distance(a, r), 'accent and red').toBeGreaterThanOrEqual(min)
    expect(distance(g, r), 'gold and red').toBeGreaterThanOrEqual(min)
  })
})

describe('the design frame', () => {
  it('is set in one place only: no page or component wraps itself in a second .pg', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const root = join(__dirname, '..', '..')
    const allowed = new Set(['app/layout.tsx', 'app/global-error.tsx'])
    const found: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(join(root, dir))) {
        const rel = `${dir}/${name}`
        if (statSync(join(root, rel)).isDirectory()) walk(rel)
        else if (/\.tsx?$/.test(name) && !allowed.has(rel) && /className=(\{[\s\S]{0,40}?)?["'\`]pg["'\`\s]/.test(readFileSync(join(root, rel), 'utf8'))) found.push(rel)
      }
    }
    walk('app')
    walk('components')
    expect(found, 'files that add their own .pg (it resets the design inside them)').toEqual([])
  })
})

describe('the fallback design and the Levels', () => {
  const src = readFileSync(fileURLToPath(new URL('../../lib/themes.ts', import.meta.url)), 'utf8')
  it('is lavender, and one of the designs in the list', () => {
    expect(DEFAULT_THEME).toBe('lavender')
    expect(isTheme(DEFAULT_THEME)).toBe(true)
    expect(THEMES.some((t) => t.id === DEFAULT_THEME)).toBe(true)
  })
  it('is the only fallback: "screening" appears once in lib/themes.ts, as its own entry', () => {
    expect(src.match(/'screening'/g)).toHaveLength(1)
    expect(src).toMatch(/\? pick : DEFAULT_THEME/)
  })
  it('speaks of Levels, not roles', () => {
    expect(src).not.toMatch(/\.role\b/)
    expect(src).toMatch(/user\.level === 'client'/)
  })
})
