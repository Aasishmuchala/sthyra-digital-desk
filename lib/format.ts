// Dates, money and counts as the screens show them. Dates in the database are 'YYYY-MM-DD'.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Today in India, as 'YYYY-MM-DD'. */
export function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
}

function parts(iso: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}
const utc = (iso: string) => {
  const p = parts(iso)
  return p ? Date.UTC(p[0], p[1] - 1, p[2]) : NaN
}

/** '12 Nov 2026'; '' for nothing. */
export function fmtDate(iso: string | null | undefined): string {
  const p = iso ? parts(iso) : null
  return p ? `${p[2]} ${MONTHS[p[1] - 1]} ${p[0]}` : ''
}
/** '12 Nov'. */
export function fmtShort(iso: string | null | undefined): string {
  const p = iso ? parts(iso) : null
  return p ? `${p[2]} ${MONTHS[p[1] - 1]}` : ''
}
/** 'Tue 8 Dec'. */
export function fmtDay(iso: string | null | undefined): string {
  if (!iso || !parts(iso)) return ''
  return `${DAYS[new Date(utc(iso)).getUTCDay()]} ${fmtShort(iso)}`
}
/** An ISO time as '14 Nov 2026, 4:12 pm' in India. */
export function fmtTime(isoTime: string | null | undefined): string {
  if (!isoTime) return ''
  const d = new Date(isoTime)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(d)
}
/** The India day ('YYYY-MM-DD') of an ISO time, for "since when" counts; null for nothing or a bad value. */
export function dayOf(isoTime: string | null | undefined): string | null {
  if (!isoTime) return null
  const d = new Date(isoTime)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d)
}
/** Whole days from a to b (b - a); negative when b is earlier. */
export function daysBetween(a: string, b: string): number {
  return Math.round((utc(b) - utc(a)) / 86_400_000)
}
/** Monday-to-Friday days from a to b, not counting a. */
export function workingDaysBetween(a: string, b: string): number {
  let n = 0
  const end = utc(b)
  for (let t = utc(a) + 86_400_000; t <= end; t += 86_400_000) {
    const day = new Date(t).getUTCDay()
    if (day !== 0 && day !== 6) n += 1
  }
  return n
}
export function addDays(iso: string, n: number): string {
  return new Date(utc(iso) + n * 86_400_000).toISOString().slice(0, 10)
}
/** '₹7,20,000'. */
export function rupees(n: number | null | undefined): string {
  return n === null || n === undefined ? '' : `₹${new Intl.NumberFormat('en-IN').format(n)}`
}
/** '₹2,10,000 a month' when `monthly`, '₹7,50,000' when not; '' for no amount. */
export function money(amount: number | null | undefined, monthly?: boolean | number | null): string {
  const r = rupees(amount)
  return r && monthly ? `${r} a month` : r
}
/** '03' for 3. */
export function two(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}
/** '31 MB', '86.4 GB'. */
export function fileSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`
  return `${bytes} B`
}
/** 'KS' for 'Kabir Sethi'. */
export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
}
/** A valid 'YYYY-MM-DD' or null (for form input). */
export function isoOrNull(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const t = utc(v)
  // Date.UTC rolls 30 February over into March: a real date reads back as itself.
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v ? v : null
}
/** Trimmed text or null (for form input). `max` characters at most. */
export function textOrNull(v: unknown, max = 2000): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}
