// Email. Composed here, kept in `outbox`, sent through SMTP by flushOutbox(). With no email service set up,
// every email is kept with status 'held' and nothing leaves the server; an admin reads them at /settings/outbox.
// Never put a password in an email: links let people choose their own.
import { createHash } from 'node:crypto'
import nodemailer, { type Transporter } from 'nodemailer'
import { all, get, newId, now, run } from '@/lib/db'

export const STUDIO = 'Sthyra Digital'

/** Stands in for the desk's address inside a stored email; swapped for DESK_PUBLIC_URL when it is sent. */
export const DESK_BASE = '[desk address]'

type Smtp = string | { host: string; port: number; secure: boolean; auth?: { user: string; pass: string } }
export type MailSettings = { smtp: Smtp | null; from: string | null; publicUrl: string | null }

function cleanUrl(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return (u.origin + u.pathname).replace(/\/+$/, '')
  } catch {
    return null
  }
}

/**
 * Every email setting, read from the environment in this one place.
 *   SMTP_URL                 smtps://user:pass@smtp.example.com:465   (or the four below)
 *   SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS
 *   MAIL_FROM                Sthyra Digital <desk@sthyradigital.com>
 *   DESK_PUBLIC_URL          https://desk.sthyra.com   (links in emails; nothing is sent without it)
 */
export function mailSettings(): MailSettings {
  const env = process.env
  let smtp: Smtp | null = null
  if (env.SMTP_URL?.trim()) smtp = env.SMTP_URL.trim()
  else if (env.SMTP_HOST?.trim()) {
    const port = Number(env.SMTP_PORT) || 587
    smtp = {
      host: env.SMTP_HOST.trim(),
      port,
      secure: port === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined,
    }
  }
  return { smtp, from: env.MAIL_FROM?.trim() || null, publicUrl: cleanUrl(env.DESK_PUBLIC_URL) }
}

/** What is missing before email can be sent, in words; null when it is all there. */
export function emailProblem(s: MailSettings = mailSettings()): string | null {
  const missing: string[] = []
  if (!s.smtp) missing.push('an email service (SMTP_URL, or SMTP_HOST with SMTP_PORT, SMTP_USER and SMTP_PASS)')
  if (!s.from) missing.push('a sender address (MAIL_FROM)')
  if (!s.publicUrl) missing.push('the address of the desk (DESK_PUBLIC_URL)')
  return missing.length ? `Missing ${missing.join(', ')}.` : null
}

export function emailConfigured(): boolean {
  return emailProblem() === null
}

/** A path inside the desk as a full link: real when DESK_PUBLIC_URL is set, the stand-in otherwise. */
export function deskLink(path: string): string {
  return `${mailSettings().publicUrl ?? DESK_BASE}${path}`
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export type Letter = {
  toEmail: string
  toName: string | null
  kind: string
  subject: string
  /** Short paragraphs, plain words. */
  paragraphs: string[]
  /** A path inside the desk, '/my-tasks', or a full link. */
  href: string
  linkLabel: string
}

/** The plain-text and HTML bodies: a greeting, a few short lines, one link, the studio's name. */
function compose(l: Letter): { text: string; html: string } {
  const first = (l.toName ?? '').trim().split(/\s+/)[0]
  const hello = first ? `Hello ${first},` : 'Hello,'
  const link = l.href.startsWith('/') ? `${DESK_BASE}${l.href}` : l.href
  const text = [hello, ...l.paragraphs, `${l.linkLabel}:\n${link}`, STUDIO].join('\n\n') + '\n'
  const p = 'margin:0 0 16px;font:15px/1.55 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1d1f'
  const html =
    `<!doctype html><html><body style="margin:0;padding:32px 24px;background:#ffffff">` +
    `<div style="max-width:560px">` +
    `<p style="${p}">${esc(hello)}</p>` +
    l.paragraphs.map((x) => `<p style="${p}">${esc(x)}</p>`).join('') +
    `<p style="${p}"><a href="${esc(link)}" style="color:#1d1d1f">${esc(l.linkLabel)}</a></p>` +
    `<p style="${p};color:#6e6e73">${STUDIO}</p>` +
    `</div></body></html>`
  return { text, html }
}

/** Keeps one email in the outbox: 'queued' when email is set up, 'held' when it is not. Answers the row id. */
export async function queueEmail(l: Letter): Promise<string | null> {
  const to = l.toEmail.trim()
  if (!to || to.length > 320 || !to.includes('@')) return null
  const { text, html } = compose(l)
  const id = newId()
  const at = now()
  await run(
    `INSERT INTO outbox (id, at, to_email, to_name, subject, text, html, status, tries, kind, next_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    id, at, to, l.toName, l.subject.slice(0, 200), text, html, emailConfigured() ? 'queued' : 'held', l.kind, at,
  )
  return id
}

// Live links ---------------------------------------------------------------------------------------------

const RESET_LINK = /\/reset\/[A-Za-z0-9_-]+/g
const REMOVED = '/reset/[link removed after sending]'
const scrub = (x: string) => x.replace(RESET_LINK, REMOVED)
const tokensIn = (x: string) => [...x.matchAll(RESET_LINK)].map((m) => m[0].slice('/reset/'.length))

/** Takes every set-password link out of one stored email, so the outbox never keeps a link that works. */
async function scrubRow(id: string): Promise<void> {
  try {
    const row = await get<{ text: string; html: string | null }>('SELECT text, html FROM outbox WHERE id = ?', id)
    if (!row) return
    await run('UPDATE outbox SET text = ?, html = ? WHERE id = ?', scrub(row.text), row.html === null ? null : scrub(row.html), id)
  } catch {
    // The email went; a link left in the outbox is cleared by the nightly job.
  }
}

/**
 * For the nightly job: scrubs the links from stored emails that were sent, are older than 7 days, or whose link
 * no longer works (used, expired, or replaced by a newer one). Answers how many emails were scrubbed.
 */
export async function scrubOldLinks(): Promise<number> {
  const week = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const t = now()
  const rows = await all<{ id: string; at: string; status: string; text: string; html: string | null }>(
    "SELECT id, at, status, text, html FROM outbox WHERE text LIKE '%/reset/%' OR html LIKE '%/reset/%'",
  )
  let n = 0
  for (const r of rows) {
    const tokens = [...tokensIn(r.text), ...tokensIn(r.html ?? '')]
    if (!tokens.length) continue // already scrubbed
    let live = false
    for (const tok of tokens) {
      const hit = await get(
        'SELECT 1 FROM reset_tokens WHERE id = ? AND used_at IS NULL AND expires_at > ?',
        createHash('sha256').update(tok).digest('hex'), t,
      )
      if (hit) {
        live = true
        break
      }
    }
    if (r.status === 'sent' || r.at <= week || !live) {
      await scrubRow(r.id)
      n += 1
    }
  }
  return n
}

// Sending ------------------------------------------------------------------------------------------------

const MAX_TRIES = 5
const WAIT_MINUTES = [1, 5, 30, 120] // after the first, second, third and fourth failed try
const CLAIM_MINUTES = 10 // a row being sent is set aside this long, so two flushes never send it twice

// A mail server that takes the connection and then says nothing counts as a failed try within seconds, not minutes
// (nodemailer's own limits are 2 minutes to connect, 30 seconds for the greeting and 10 minutes of silence).
const LIMITS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 }
/** How long one flush keeps taking new emails; the rest stay queued for the next run. */
export const FLUSH_BUDGET_MS = 30_000

type Holder = typeof globalThis & { __deskMail?: { key: string; t: Transporter } }

function transporter(smtp: Smtp): Transporter {
  const g = globalThis as Holder
  const key = typeof smtp === 'string' ? smtp : JSON.stringify(smtp)
  if (!g.__deskMail || g.__deskMail.key !== key) {
    g.__deskMail = {
      key,
      t: nodemailer.createTransport(typeof smtp === 'string' ? { url: smtp, ...LIMITS } : { ...smtp, ...LIMITS }),
    }
  }
  return g.__deskMail.t
}

const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

const SWITCHED_OFF = 'Their login is switched off.'
const LINK_GONE = 'Its set-password link was taken out, so it cannot be sent again. Send a new set-password link instead.'
/** A stored email whose set-password link was scrubbed: sent now, it would carry no link that works. */
const linkGone = (r: { text: string; html: string | null }) => r.text.includes(REMOVED) || !!r.html?.includes(REMOVED)
/** The address is a person's whose login is switched off. An address that is nobody's is not. */
const switchedOff = async (email: string) => !!(await get('SELECT 1 AS one FROM users WHERE lower(email) = lower(?) AND active = 0', email))

type Queued = { id: string; to_email: string; to_name: string | null; subject: string; text: string; html: string | null; tries: number }

/**
 * Sends up to `max` queued emails whose time has come. A failure waits longer each time (1, 5, 30, 120 minutes)
 * and is marked 'failed' after five tries. Refuses to send anything until email is fully set up. Never throws.
 * Several may run at once (one per serverless function): each row is claimed in the database before it is sent.
 * An email to a person whose login has been switched off since is not sent: it is marked failed, and says why. So is
 * one whose set-password link was taken out (the nightly job scrubs links a week old or no longer working).
 * Once `budgetMs` has passed it claims no more emails (the one being sent finishes); the rest wait for the next run.
 */
export async function flushOutbox(max = 20, budgetMs = FLUSH_BUDGET_MS): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 }
  const stopAt = Date.now() + budgetMs
  try {
    const s = mailSettings()
    if (emailProblem(s) || !s.smtp || !s.from || !s.publicUrl) return out
    const t = transporter(s.smtp)
    const at = now()
    const rows = await all<Queued>(
      `SELECT id, to_email, to_name, subject, text, html, tries FROM outbox
        WHERE status = 'queued' AND (next_at IS NULL OR next_at <= ?) ORDER BY at LIMIT ?`,
      at, Math.max(1, Math.min(200, Math.floor(max))),
    )
    for (const row of rows) {
      if (Date.now() >= stopAt) break
      const claimed = await run(
        "UPDATE outbox SET next_at = ? WHERE id = ? AND status = 'queued' AND (next_at IS NULL OR next_at <= ?)",
        later(CLAIM_MINUTES), row.id, at,
      )
      if (claimed.changes !== 1) continue
      if (await switchedOff(row.to_email)) {
        await run("UPDATE outbox SET status = 'failed', last_error = ?, next_at = NULL WHERE id = ?", SWITCHED_OFF, row.id)
        out.failed += 1
        continue
      }
      if (linkGone(row)) {
        await run("UPDATE outbox SET status = 'failed', last_error = ?, next_at = NULL WHERE id = ?", LINK_GONE, row.id)
        out.failed += 1
        continue
      }
      const fill = (x: string) => x.split(DESK_BASE).join(s.publicUrl as string)
      try {
        await t.sendMail({
          from: s.from,
          to: row.to_name ? { name: row.to_name, address: row.to_email } : row.to_email,
          subject: row.subject,
          text: fill(row.text),
          html: row.html ? fill(row.html) : undefined,
        })
        await run("UPDATE outbox SET status = 'sent', sent_at = ?, tries = tries + 1, last_error = NULL, next_at = NULL WHERE id = ?", now(), row.id)
        await scrubRow(row.id)
        out.sent += 1
      } catch (e) {
        const tries = row.tries + 1
        const error = (e instanceof Error ? e.message : String(e)).slice(0, 500)
        if (tries >= MAX_TRIES) {
          await run("UPDATE outbox SET status = 'failed', tries = ?, last_error = ?, next_at = NULL WHERE id = ?", tries, error, row.id)
          out.failed += 1
        } else {
          await run('UPDATE outbox SET tries = ?, last_error = ?, next_at = ? WHERE id = ?', tries, error, later(WAIT_MINUTES[tries - 1]), row.id)
        }
      }
    }
  } catch {
    // A broken database or transport must never reach the caller; the rows stay queued for the next run.
  }
  return out
}

/** Puts a failed or held email back in the queue. Held ones only once email is set up; never one to a person whose
 * login is switched off, nor one whose set-password link was taken out. */
export async function requeue(id: string): Promise<string | null> {
  const row = await get<{ status: string; to_email: string; text: string; html: string | null }>('SELECT status, to_email, text, html FROM outbox WHERE id = ?', id)
  if (!row) return 'That email is not in the outbox.'
  if (row.status !== 'failed' && row.status !== 'held') return 'Only a failed or held email can be sent again.'
  if (await switchedOff(row.to_email)) return SWITCHED_OFF
  if (linkGone(row)) return LINK_GONE
  if (row.status === 'held' && !emailConfigured()) return 'Email is not set up yet, so it cannot be sent.'
  await run("UPDATE outbox SET status = 'queued', tries = 0, last_error = NULL, next_at = ? WHERE id = ?", now(), id)
  return null
}
