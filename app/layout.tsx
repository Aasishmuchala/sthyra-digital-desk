import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { currentUser } from '@/lib/auth'
import { schemeOf, themeFor } from '@/lib/themes'
import './globals.css'
import './additions.css'

// Every page reads who is signed in, so nothing is built ahead of time. That also lets the page policy work:
// proxy.ts gives each request a fresh nonce in its Content-Security-Policy header, and Next stamps it on its own
// scripts as it renders. Nothing here may add an inline <script>; a <Script> needs `nonce` from headers().get('x-nonce').
export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Sthyra Digital', robots: { index: false, follow: false } }
export const viewport: Viewport = { width: 'device-width', initialScale: 1 }

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = await themeFor(await currentUser())
  return (
    <html lang="en" style={{ colorScheme: schemeOf(theme) }}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@1,6..96,400..700&family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500;1,600&family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@300..700&family=Manrope:wght@200..800&family=Space+Grotesk:wght@300..700&display=swap"
        />
      </head>
      <body className="pg" data-theme={theme} style={{ margin: 0, minHeight: '100vh' }}>
        {children}
      </body>
    </html>
  )
}
