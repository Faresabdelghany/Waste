"use client"

// The citizen portal's frame (ADR-0013, #382, #383). A portal session — a
// Customer's Portal Account, signed in by magic link — sees whom it is signed
// in as and its three pages: the Properties its Customer is a party to today,
// its Tickets and its Invoices. Every other caller keeps the fixture preview
// the office's Citizen Portal module opens: fixture mode, and an office
// session on the Pilot, whose token the portal's door refuses.
import type { ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { SignOut, Warning } from "@phosphor-icons/react/dist/ssr"
import type { PortalMe } from "@waste/contracts/portal"

import { useApiSession } from "@/components/platform/api-session-store"
import { usePortalRead, type PortalRead } from "@/components/portal/use-portal-read"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Parts } from "@/components/ui/parts"
import { RestrictedWorkspaceShell } from "@/components/waste/restricted-workspace-shell"
import { get } from "@/lib/api/client"
import { PORTAL_PATH } from "@/lib/api/portal-session"

export function PortalShell({ children }: { children: ReactNode }) {
  const { portal } = useApiSession()
  return portal ? <PortalFrame>{children}</PortalFrame> : <RestrictedWorkspaceShell persona="citizen" />
}

const PAGES = [
  { href: PORTAL_PATH, label: "Properties", within: `${PORTAL_PATH}/properties` },
  { href: `${PORTAL_PATH}/tickets`, label: "Tickets", within: `${PORTAL_PATH}/tickets` },
  { href: `${PORTAL_PATH}/invoices`, label: "Invoices", within: `${PORTAL_PATH}/invoices` },
] as const

function PortalFrame({ children }: { children: ReactNode }) {
  const { signOut } = useApiSession()
  const pathname = usePathname()
  const me = usePortalRead("me", (client) => get<PortalMe>(client, "/portal/me"))

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6">
        <header className="space-y-4">
          <div className="flex min-h-11 items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold leading-tight">{me.status === "ready" ? me.value.customer.name : "Customer portal"}</p>
              {me.status === "ready" && (
                <p className="truncate text-sm text-muted-foreground">
                  <Parts items={[me.value.company.name, me.value.account.email]} />
                </p>
              )}
            </div>
            <Button variant="ghost" size="sm" onClick={() => void signOut()}>
              <SignOut aria-hidden />
              Sign out
            </Button>
          </div>
          <nav aria-label="Portal" className="flex gap-5 border-b border-border text-sm">
            {PAGES.map((page) => {
              const current = pathname === page.href || pathname.startsWith(`${page.within}/`)
              return (
                <Link key={page.href} href={page.href} aria-current={current ? "page" : undefined} className="-mb-px border-b-2 border-transparent py-2 text-muted-foreground hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground">
                  {page.label}
                </Link>
              )
            })}
          </nav>
        </header>
        <main>{children}</main>
      </div>
    </div>
  )
}

/** What a page shows of its read until it is there: that it is being read, or the API's sentence on why it was not. */
export function PortalAnswer<T>({ read, reading, children }: { read: PortalRead<T>; reading: string; children: (value: T) => ReactNode }) {
  if (read.status === "loading") {
    return (
      <p role="status" className="py-8 text-center text-sm text-muted-foreground">
        {reading}
      </p>
    )
  }
  if (read.status === "failed") {
    return (
      <Alert variant="destructive">
        <Warning aria-hidden />
        <AlertTitle>This could not be read</AlertTitle>
        <AlertDescription>{read.sentence}. Reload the page to try again.</AlertDescription>
      </Alert>
    )
  }
  return children(read.value)
}
