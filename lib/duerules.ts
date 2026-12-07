// Due rules: how a Template task says when it is due. Pure functions; dates are 'YYYY-MM-DD' text and all the
// arithmetic is in UTC, so the machine's time zone cannot move a day.
//   stage:N   the N-th working day of the task's Stage (N 1 to 60; Fixed-scope)
//   day:N     day N of the Cycle's month (N 1 to 31, capped at the month's last day)
//   before:N  N days before the Cycle's month starts (N 1 to 10)
//   next:N    day N of the month after the Cycle's (N 1 to 28)
// People type them as docs/templates.md shows: "4" (Fixed-scope); "12", "-5" or "Next 3" (Retainer).

export type DueKind = 'fixed' | 'retainer'

const DAY_MS = 86_400_000

function toMs(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN
}
function fromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/** What a person typed, as a rule: null for blank, 'invalid' when it is not one of the forms for `kind`. */
export function parseDue(text: string | null | undefined, kind: DueKind): string | null | 'invalid' {
  const t = (text ?? '').trim()
  if (t === '') return null
  if (kind === 'fixed') {
    if (!/^\d+$/.test(t)) return 'invalid'
    const n = Number(t)
    return n >= 1 && n <= 60 ? `stage:${n}` : 'invalid'
  }
  const next = /^next\s+(\d+)$/i.exec(t)
  if (next) {
    const n = Number(next[1])
    return n >= 1 && n <= 28 ? `next:${n}` : 'invalid'
  }
  if (/^\d+$/.test(t)) {
    const n = Number(t)
    return n >= 1 && n <= 31 ? `day:${n}` : 'invalid'
  }
  const neg = /^-\s*(\d+)$/.exec(t)
  if (neg) {
    const n = Number(neg[1])
    return n >= 1 && n <= 10 ? `before:${n}` : 'invalid'
  }
  return 'invalid'
}

/** A stored rule, as a person would type it (the inverse of parseDue); '' for none. */
export function showDue(rule: string | null | undefined): string {
  const m = /^(stage|day|before|next):(\d+)$/.exec(rule ?? '')
  if (!m) return ''
  if (m[1] === 'before') return `-${m[2]}`
  if (m[1] === 'next') return `Next ${m[2]}`
  return m[2]
}

/** The n-th working day (Monday to Friday) counting `start` as day 1 when it is one, else from the next Monday. */
export function nthWorkingDay(start: string, n: number): string {
  let ms = toMs(start)
  let dow = new Date(ms).getUTCDay()
  if (dow === 6) ms += 2 * DAY_MS
  else if (dow === 0) ms += DAY_MS
  for (let left = Math.max(1, Math.floor(n)) - 1; left > 0; left--) {
    ms += DAY_MS
    dow = new Date(ms).getUTCDay()
    if (dow === 6) ms += 2 * DAY_MS
    else if (dow === 0) ms += DAY_MS
  }
  return fromMs(ms)
}

/** The date a rule gives, or null when it needs something not given. A date before `notBefore` becomes `notBefore`. */
export function dueFromRule(
  rule: string | null | undefined,
  ctx: { stageStart?: string | null; cycleMonth?: string | null; notBefore?: string | null },
): string | null {
  const m = /^(stage|day|before|next):(\d+)$/.exec(rule ?? '')
  if (!m) return null
  const n = Number(m[2])
  const month = /^(\d{4})-(\d{2})$/.exec(ctx.cycleMonth ?? '')
  let out: string | null = null
  if (m[1] === 'stage') {
    if (ctx.stageStart && !Number.isNaN(toMs(ctx.stageStart))) out = nthWorkingDay(ctx.stageStart, n)
  } else if (month) {
    const y = Number(month[1])
    const mo = Number(month[2]) - 1
    if (m[1] === 'day') {
      const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate()
      out = fromMs(Date.UTC(y, mo, Math.min(n, last)))
    } else if (m[1] === 'before') {
      out = fromMs(Date.UTC(y, mo, 1) - n * DAY_MS)
    } else {
      out = fromMs(Date.UTC(y, mo + 1, n))
    }
  }
  if (out && ctx.notBefore && out < ctx.notBefore) return ctx.notBefore
  return out
}
