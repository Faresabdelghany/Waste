"use client"

// The sign-in gate (Issue #150), in the root layout around every page. With
// the adapter off it is not there at all: fixture mode, local development and
// e2e render exactly as before. With it on — the Pilot — no page but /login
// renders without a session: nothing but the empty frame is drawn until the
// browser's session has been read, so fixture data never flashes, and a visitor without one is sent
// to /login, carrying where they were going unless their session ended by a
// sign-out or a refusal, and a Service Provider's account on an
// office page is sent to its own landing (lib/api/landing.ts holds the rules
// and their tests). A portal session (#382) is kept to the portal's pages
// (lib/api/portal-session.ts), and a visitor to them signs in at the
// portal's own sign-in.
import { usePathname, useRouter } from "next/navigation"
import { Suspense, useDeferredValue, useEffect, type ReactNode } from "react"

import { ShellFrame } from "@/components/shell-frame"
import { useApiConfigured, useApiSession } from "@/components/platform/api-session-store"
import { gateOf, isFramed, landingRedirectOf, signInTarget } from "@/lib/api/landing"
import { portalRedirectOf } from "@/lib/api/portal-session"

export function SignInGate({ children }: { children: ReactNode }) {
  if (!useApiConfigured()) return children
  // Suspense above usePathname: under Cache Components a route with an
  // unknown dynamic param cannot resolve its pathname while prerendering.
  return (
    <Suspense fallback={null}>
      <PilotGate>{children}</PilotGate>
    </Suspense>
  )
}

function PilotGate({ children }: { children: ReactNode }) {
  const { hydrated, session, ended, me, portal } = useApiSession()
  const pathname = usePathname()
  const router = useRouter()
  const gate = gateOf({ configured: true, hydrated, signedIn: session !== null }, pathname)
  // A portal session (#382) lives under /portal alone, and a Service Provider's account on an office page goes to its own landing (#704); a portal session has no /me, so the second never sends it.
  const elsewhere = gate === "show" && session !== null ? (portalRedirectOf(portal, pathname) ?? landingRedirectOf(me, pathname)) : null

  const open = gate === "show" && elsewhere === null
  // Opened as a deferred update, closed at once: the frame already on screen stays until the page's code is in. Opened outright the page would suspend, its boundary fall back to the same frame, and React hold a boundary that has just fallen back for 300 ms however soon the code lands.
  const opened = useDeferredValue(open)

  useEffect(() => {
    if (gate === "sign-in") router.replace(signInTarget(ended, `${window.location.pathname}${window.location.search}`))
    else if (elsewhere !== null) router.replace(elsewhere)
  }, [gate, ended, elsewhere, router])

  // While the session is read, and while the page's own chunk is on its way, the office's frame stands empty in its place (`ShellFrame`): never a record, a name or a number.
  const frame = isFramed(pathname) ? <ShellFrame /> : null
  return <Suspense fallback={frame}>{open && opened ? children : frame}</Suspense>
}
