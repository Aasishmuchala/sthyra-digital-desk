// The headers every answer carries, the page policy (CSP) and the cross-site check. No database: proxy.ts imports it.
import { isDevelopment, isProduction, PUBLIC_HOST, STORAGE_ORIGINS } from './config'

/** A fresh, unguessable nonce for one request. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...bytes))
}

/** The Content-Security-Policy for one request. Inline style attributes are allowed; inline scripts need the nonce. */
export function contentSecurityPolicy(nonce: string): string {
  const storage = STORAGE_ORIGINS.length ? ` ${STORAGE_ORIGINS.join(' ')}` : ''
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' blob: data:${storage}`,
    `media-src 'self' blob:${storage}`,
    `connect-src 'self'${storage}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ')
}

/** The fixed headers, set on every answer (pages, files, redirects and refusals). */
export function securityHeaders(): [string, string][] {
  const out: [string, string][] = [
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['X-Frame-Options', 'DENY'],
    ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
    ['Cross-Origin-Opener-Policy', 'same-origin'],
    ['X-Robots-Tag', 'noindex, nofollow'],
  ]
  if (isProduction) out.push(['Strict-Transport-Security', 'max-age=63072000; includeSubDomains'])
  return out
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * True when a request that changes something came from another site: its Origin is missing, unreadable, or names
 * a host other than this one (the Host header, the forwarded host from our own reverse proxy, or DESK_PUBLIC_URL).
 * GET, HEAD and OPTIONS are never cross-site by this test. Route handlers outside the proxy may call it too.
 */
export function isCrossSite(request: Request): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return false
  const origin = request.headers.get('origin')
  if (!origin || origin === 'null') return true
  let from: string
  try {
    from = new URL(origin).host.toLowerCase()
  } catch {
    return true
  }
  const hosts = new Set<string>()
  const host = request.headers.get('host')
  if (host) hosts.add(host.trim().toLowerCase())
  const forwarded = request.headers.get('x-forwarded-host')
  if (forwarded) hosts.add(forwarded.split(',')[0].trim().toLowerCase())
  if (PUBLIC_HOST) hosts.add(PUBLIC_HOST)
  return !hosts.has(from)
}
