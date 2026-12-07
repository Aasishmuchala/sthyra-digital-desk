import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // `npm run typecheck` is the type check. DESK_SKIP_TYPECHECK=1 lets a trial build go ahead while tests are mid-change.
  typescript: { ignoreBuildErrors: process.env.DESK_SKIP_TYPECHECK === '1' },
  poweredByHeader: false,
  devIndicators: false,
  // DESK_DIST builds somewhere else (tests build beside the owner's copy without touching .next).
  distDir: process.env.DESK_DIST || '.next',
  // This folder is the project root (the folders above it hold other projects); both settings must agree.
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  // Hosted on Vercel, no request body may pass 4.5 MB; big files go from the browser straight to the bucket.
  experimental: { serverActions: { bodySizeLimit: '4mb' } },
  async headers() {
    // proxy.ts sets these everywhere else; it skips this route because its request body can be large.
    const skipped = ['/api/upload/:path*']
    return skipped.map((source) => ({ source, headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
    ] }))
  },
}
export default nextConfig
