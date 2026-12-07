'use client'
// On a phone the bar's links are one row that scrolls sideways (app/additions.css): this brings the current page's
// link into view. It draws nothing.
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

export function NavCurrent() {
  const path = usePathname()
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('.bar .nav')
    const here = nav?.querySelector<HTMLElement>('a[aria-current]')
    if (!nav || !here || nav.scrollWidth <= nav.clientWidth) return
    const off = here.getBoundingClientRect().left - nav.getBoundingClientRect().left
    nav.scrollLeft += off - (nav.clientWidth - here.offsetWidth) / 2
  }, [path])
  return null
}
