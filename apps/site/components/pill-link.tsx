import Link from "next/link"

type Tone = "ink" | "glass" | "lime"

export function PillLink({ href, tone = "ink", children }: { href: string; tone?: Tone; children: string }) {
  return (
    <Link href={href} className={`pill pill--${tone}`}>
      {children}
      <span className="pill__disc" aria-hidden="true">
        <svg viewBox="0 0 12 12" width="12" height="12">
          <path d="M2.5 9.5l7-7M4 2.5h5.5V8" fill="none" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      </span>
    </Link>
  )
}
