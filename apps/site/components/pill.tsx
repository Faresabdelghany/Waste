import Link from "next/link"
import type { ReactNode } from "react"

/** The arrow disc that ends every call to action. */
export function Arrow() {
  return (
    <span className="pill__disc" aria-hidden="true">
      <svg viewBox="0 0 12 12" width="12" height="12">
        <path d="M2.5 9.5l7-7M4 2.5h5.5V8" fill="none" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    </span>
  )
}

export function Pill({ href, tone, children }: { href: string; tone: "ink" | "lime" | "glass"; children: ReactNode }) {
  return (
    <Link className={`pill pill--${tone}`} href={href}>
      {children}
      <Arrow />
    </Link>
  )
}
