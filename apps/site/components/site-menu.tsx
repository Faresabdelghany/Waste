"use client"

import { usePathname } from "next/navigation"
import { useEffect, useRef, type MouseEvent, type ReactNode } from "react"

// The small screens' menu. It opens with no script; with script it closes
// again when a link in it is picked, and whenever the path changes.
export function SiteMenu({ children }: { children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null)
  const pathname = usePathname()

  useEffect(() => {
    if (menu.current) menu.current.open = false
  }, [pathname])

  function closeOnLink(event: MouseEvent<HTMLElement>) {
    if (menu.current && event.target instanceof Element && event.target.closest("a")) menu.current.open = false
  }

  return (
    <details className="site-menu" ref={menu}>
      <summary>Menu</summary>
      <nav aria-label="Main, small screens" onClick={closeOnLink}>
        {children}
      </nav>
    </details>
  )
}
