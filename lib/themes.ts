// The designs: the first ten, then six dark and six light (`group` puts them under a heading in the picker).
// The CSS for each is in app/globals.css under .pg[data-theme='<id>'] (the first, screening, is plain .pg; the fallback design is lavender).
import { get, run } from './db'
import type { User } from './types'

export const THEMES = [
  { id: 'screening', name: 'Screening room', line: 'Black room, warm white, italic serif.', bg: '#0b0b0b', panel: '#1c1b19', edge: '#3a3733', ink: '#f4f1ea', accent: '#c9a877', group: 'Classic' },
  { id: 'glass', name: 'Glass', line: 'Frosted panels over soft colour.', bg: 'linear-gradient(135deg, #2f2960, #0c0b14 60%, #33183a)', panel: 'rgba(255,255,255,0.14)', edge: 'rgba(255,255,255,0.32)', ink: '#f6f4ff', accent: '#c6bfff', group: 'Classic' },
  { id: 'paper', name: 'Paper', line: 'Cream page and dark ink, for long reading.', bg: '#f5f1e8', panel: '#e2dbcc', edge: '#cfc6b4', ink: '#1a1815', accent: '#7a5a2e', group: 'Classic' },
  { id: 'daylight', name: 'Daylight glass', line: 'The glass design in a bright room.', bg: 'linear-gradient(135deg, #cfd6ff, #eef1f8 55%, #ffd9e6)', panel: 'rgba(255,255,255,0.78)', edge: 'rgba(20,30,60,0.2)', ink: '#141a2a', accent: '#3b4ee0', group: 'Classic' },
  { id: 'graphite', name: 'Graphite', line: 'Neutral grey with one clear blue.', bg: '#17181b', panel: '#292c31', edge: '#3d4047', ink: '#f2f3f5', accent: '#7fb2ff', group: 'Classic' },
  { id: 'blueprint', name: 'Blueprint', line: 'Drawing-office blue, square corners.', bg: '#0a1a33', panel: '#15305a', edge: '#2f558c', ink: '#eaf2ff', accent: '#7fd4ff', group: 'Classic' },
  { id: 'terracotta', name: 'Terracotta', line: 'Warm clay and soft corners.', bg: '#1c1410', panel: '#32241c', edge: '#4d3a32', ink: '#f7ede4', accent: '#e08a5b', group: 'Classic' },
  { id: 'forest', name: 'Forest', line: 'Deep green with brass.', bg: '#0e1712', panel: '#1c2c22', edge: '#31453a', ink: '#eef4ec', accent: '#9fd3a8', group: 'Classic' },
  { id: 'mono', name: 'Mono', line: 'Black on white and nothing else.', bg: '#ffffff', panel: '#e8e8e8', edge: '#bdbdbd', ink: '#0a0a0a', accent: '#0a0a0a', group: 'Classic' },
  { id: 'dusk', name: 'Dusk', line: 'Violet evening with rounded controls.', bg: 'linear-gradient(160deg, #2a1a4a, #151022 50%, #34183e)', panel: '#2a2043', edge: '#44366a', ink: '#f4effd', accent: '#f29bd0', group: 'Classic' },
  { id: 'lavender', name: 'Lavender', line: 'Cinematic indigo, frosted glass, wide capitals.', group: 'Dark', bg: 'radial-gradient(120% 90% at 10% 0%, #3a3463, #0d0c16 62%)', panel: 'rgba(198,191,255,0.12)', edge: 'rgba(198,191,255,0.38)', ink: '#f4f2ff', accent: '#c6bfff' },
  { id: 'noir', name: 'Noir', line: 'Pure black, large italic serif, one electric blue.', group: 'Dark', bg: '#000000', panel: '#0d0d0d', edge: '#3a3a3a', ink: '#f2f2f2', accent: '#6f8cff' },
  { id: 'aurora', name: 'Aurora', line: 'Teal and violet light behind glass.', group: 'Dark', bg: 'radial-gradient(90% 80% at 0% 0%, #0f5a52, transparent 60%), radial-gradient(90% 80% at 100% 10%, #3b2a78, transparent 60%), #071018', panel: 'rgba(255,255,255,0.1)', edge: 'rgba(150,240,215,0.4)', ink: '#ecfbf6', accent: '#7ef0c9' },
  { id: 'oxblood', name: 'Oxblood', line: 'Deep burgundy, cream ink, Garamond italic.', group: 'Dark', bg: 'radial-gradient(120% 90% at 50% -10%, #4a1a24, #1a0a0d 70%)', panel: '#2a1216', edge: '#5a2a31', ink: '#f6ece6', accent: '#f0c9b8' },
  { id: 'lagoon', name: 'Lagoon', line: 'Deep teal water with a seafoam mark.', group: 'Dark', bg: '#062a2e', panel: '#0c3a3f', edge: '#1d5a60', ink: '#e9f7f5', accent: '#a8f0e2' },
  { id: 'carbon', name: 'Carbon', line: 'A technical instrument: dot grid, mono, lime.', group: 'Dark', bg: 'radial-gradient(rgba(220,240,200,0.16) 1px, transparent 1.6px) 0 0 / 10px 10px, #0c0d0c', panel: '#151715', edge: '#3a403a', ink: '#eef2ea', accent: '#c8f542' },
  { id: 'marble', name: 'Marble', line: 'Warm white stone, bronze, upright serif.', group: 'Light', bg: 'linear-gradient(118deg, #f4f3f0 40%, #e6e3dd 44%, #f4f3f0 50%)', panel: '#ffffff', edge: '#d9d6d0', ink: '#1d1c1a', accent: '#6e4a30' },
  { id: 'concrete', name: 'Concrete', line: 'Brutalist grey, heavy black edges, orange.', group: 'Light', bg: '#d6d5d1', panel: '#c8c7c2', edge: '#0e0e0e', ink: '#0e0e0e', accent: '#e2510a' },
  { id: 'sandstone', name: 'Sandstone', line: 'Warm beige with deep teal, soft and rounded.', group: 'Light', bg: '#efe4d2', panel: '#e6d8c1', edge: '#d2bf9f', ink: '#2b2118', accent: '#1f5f6b' },
  { id: 'linen', name: 'Linen', line: 'Calm off-white with sage, airy.', group: 'Light', bg: '#f7f5f0', panel: '#ffffff', edge: '#e4dfd5', ink: '#2a2a28', accent: '#4f7259' },
  { id: 'porcelain', name: 'Porcelain', line: 'Cool white, navy ink, cobalt.', group: 'Light', bg: '#f6f8fb', panel: '#ffffff', edge: '#dde3ec', ink: '#14213d', accent: '#1f4fd8' },
  { id: 'blush', name: 'Blush', line: 'Pale rose with plum, round buttons, italic serif.', group: 'Light', bg: 'radial-gradient(110% 90% at 100% 0%, #f4c4ca, #fbf1ef 65%)', panel: '#fff7f5', edge: '#ecd6d2', ink: '#3a2226', accent: '#7a3f66' },
] as const

/** The design used wherever nothing has been chosen. */
export const DEFAULT_THEME = 'lavender'

export type ThemeId = (typeof THEMES)[number]['id']
export const isTheme = (v: unknown): v is ThemeId => typeof v === 'string' && THEMES.some((t) => t.id === v)

/**
 * Whether a design is a dark page or a light one, read from its ink: light ink means a dark page. The root layout
 * tells the browser, so the parts the browser draws itself show on the page: the calendar button of a date field,
 * an empty tick box, a drop-down list, the scroll bars.
 */
export function schemeOf(id: string): 'dark' | 'light' {
  const ink: string = THEMES.find((t) => t.id === id)?.ink ?? '#ffffff'
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16))
  return r * 299 + g * 587 + b * 114 > 127_500 ? 'dark' : 'light'
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
/** How many designs there are, in words with a capital: 'Twenty-two'. */
export function designCountWords(n: number = THEMES.length): string {
  const w = n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '') : String(n)
  return w.charAt(0).toUpperCase() + w.slice(1)
}

export async function getSetting(key: string, fallback: string): Promise<string> {
  return (await get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key))?.value ?? fallback
}
export async function setSetting(key: string, value: string): Promise<void> {
  await run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value)
}

/**
 * The design this person sees.
 * - Staff: the studio's design when it has chosen "one design for everyone", otherwise each person's own.
 * - Clients: the client design when one is set, otherwise the studio's design. A client has no screen to pick a
 *   design on, so "the same design as the studio" means the studio's own, whichever way the studio people choose.
 * - Nobody signed in (the sign-in page): the studio's design.
 */
export async function themeFor(user: User | null): Promise<ThemeId> {
  const mode = await getSetting('design_mode', 'each')
  const studio = await getSetting('studio_theme', DEFAULT_THEME)
  const client = await getSetting('client_theme', 'same')
  const pick = !user ? studio : user.level === 'client' ? (client === 'same' ? studio : client) : mode === 'one' ? studio : user.theme
  return isTheme(pick) ? pick : DEFAULT_THEME
}
