'use client'
// The account menu at the end of the top bar: a button that reads '<Name> · <Level>', opening a small panel with
// Account, Design and Sign out (a real form that posts the sign-out action). Click, Enter, Space or Arrow down opens
// it (the keys move focus to the first item); Arrow up and down move between the items; Escape closes it and puts
// focus back on the button; a click outside, or focus moving elsewhere, closes it. Tab is never trapped.
//   <AccountMenu name={user.name} level={LEVELS_LABEL[user.level]} />
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { signOutAction } from '@/app/actions'
import s from './shell.module.css'

export function AccountMenu({ name, level }: { name: string; level: string }) {
  const path = usePathname()
  // Open on the page where it was opened: moving to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null)
  const open = openOn !== null && openOn === path
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const focusFirst = useRef(false)
  const pressing = useRef(false)
  const id = useId()

  const items = () => [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  const show = (byKey: boolean) => {
    focusFirst.current = byKey
    setOpenOn(path)
  }
  const hide = (refocus: boolean) => {
    setOpenOn(null)
    if (refocus) button.current?.focus()
  }

  // Opened by a key: the first item takes focus once the panel is drawn.
  useEffect(() => {
    if (open && focusFirst.current) {
      focusFirst.current = false
      items()[0]?.focus()
    }
  }, [open])

  // A press anywhere outside closes it, leaving focus where the press put it.
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpenOn(null)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (open) items()[0]?.focus()
      else show(true)
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      hide(true)
    }
  }

  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      hide(true)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      list[Math.min(at + 1, list.length - 1)]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (at <= 0) button.current?.focus()
      else list[at - 1]?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      list[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      list[list.length - 1]?.focus()
    }
  }

  return (
    <div
      ref={wrap}
      className={s.menu}
      onPointerDown={() => {
        // A press inside may drop focus to the page (on the panel's padding, or Safari not focusing a clicked link):
        // that blur must not close the menu before the click lands.
        pressing.current = true
        document.addEventListener('pointerup', () => (pressing.current = false), { once: true })
      }}
      onBlur={(e) => {
        // Focus went elsewhere: to another part of the page, or off it (Tab past the last item).
        const to = e.relatedTarget as Node | null
        if (open && !pressing.current && !(to && wrap.current?.contains(to))) setOpenOn(null)
      }}
    >
      <button
        ref={button}
        type="button"
        className={`who ${s.button}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        // detail 0: the click came from Enter or Space, so the first item takes focus.
        onClick={(e) => (open ? hide(false) : show(e.detail === 0))}
        onKeyDown={onButtonKey}
      >
        {name}<span className={s.level}> · {level}</span>
        <svg className={s.caret} viewBox="0 0 10 10" aria-hidden="true" focusable="false">
          <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div ref={panel} id={id} className={s.panel} role="menu" aria-label="Your account" onKeyDown={onPanelKey}>
          <Link
            className={s.item}
            href="/account"
            role="menuitem"
            aria-current={path === '/account' ? 'page' : undefined}
            onClick={() => setOpenOn(null)}
          >
            Account
          </Link>
          <Link
            className={s.item}
            href="/design"
            role="menuitem"
            aria-current={path === '/design' ? 'page' : undefined}
            onClick={() => setOpenOn(null)}
          >
            Design
          </Link>
          <div className={s.rule} role="separator" />
          <form action={signOutAction}>
            <button className={s.item} type="submit" role="menuitem">
              Sign out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  )
}

export default AccountMenu
