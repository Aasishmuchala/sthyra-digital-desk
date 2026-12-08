// Runs before every request (Next 16's proxy, formerly middleware). It never touches the database.
//   1. A fresh nonce and a strict Content-Security-Policy for every page; Next reads the nonce from the request's
//      CSP header and stamps it on its own scripts, and pages can read it from the `x-nonce` header.
//   2. The fixed security headers on every answer.
//   3. Anything that changes something (not GET, HEAD or OPTIONS) must come from this site's own pages.
//   4. A page asked for with no session cookie goes straight to sign-in. The real checks stay in the pages.
import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIES } from '@/lib/security/config'
import { contentSecurityPolicy, isCrossSite, newNonce, securityHeaders } from '@/lib/security/headers'

// Pages anyone may open without being signed in (and everything under them).
const OPEN = ['/sign-in', '/setup', '/reset']

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`)

function withHeaders<T extends Response>(response: T, csp?: string): T {
  for (const [key, value] of securityHeaders()) response.headers.set(key, value)
  if (csp) response.headers.set('Content-Security-Policy', csp)
  return response
}

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname
  const api = under(path, '/api')

  if (isCrossSite(request)) {
    return withHeaders(new NextResponse('This request came from another site, so it was refused.', {
      status: 403,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    }))
  }

  const method = request.method.toUpperCase()
  const isPage = (method === 'GET' || method === 'HEAD') && !api && !under(path, '/_next') && !/\.[A-Za-z0-9]+$/.test(path)
  const signedIn = SESSION_COOKIES.some((name) => request.cookies.has(name))
  if (isPage && !signedIn && !OPEN.some((base) => under(path, base))) {
    const to = request.nextUrl.clone()
    to.pathname = '/sign-in'
    to.search = ''
    return withHeaders(NextResponse.redirect(to, 307))
  }

  // API answers are data and files, never documents with scripts: they get the fixed headers but no page policy.
  if (api) return withHeaders(NextResponse.next())

  const nonce = newNonce()
  const csp = contentSecurityPolicy(nonce)
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  // For lib/guard.ts: where this request is going (so a person who must choose a password is sent to /account first).
  requestHeaders.set('x-desk-path', request.nextUrl.pathname)
  requestHeaders.set('Content-Security-Policy', csp)
  return withHeaders(NextResponse.next({ request: { headers: requestHeaders } }), csp)
}

export const config = {
  matcher: [
    // Skipped: static build files and the favicon; and the route that takes large bodies
    // (upload pieces up to 16 MB), because a request that passes through the proxy
    // has its body cut off at 10 MB (experimental.proxyClientMaxBodySize). That route checks its own sender
    // (`isCrossSite` from lib/security/headers.ts); SameSite=Lax session cookies also keep other sites out.
    // The icon (app/icon.svg, /icon.svg) passes through: it is a file, so nobody is sent to sign-in for it.
    '/((?!_next/static|_next/image|favicon|api/upload).*)',
  ],
}
