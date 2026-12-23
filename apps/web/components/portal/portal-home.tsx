"use client"

// /portal (#382). A portal session — a Customer's Portal Account, signed in
// by magic link — sees the portal on the API: whom it is signed in as, and
// the Properties its Customer is a party to today, which is the fence every
// later portal read stands behind (#383). Every other caller keeps the
// fixture preview the office's Citizen Portal module opens: fixture mode, and
// an office session on the Pilot, whose token the portal's door refuses.
import { useEffect, useState } from "react"
import { House, SignOut, Warning } from "@phosphor-icons/react/dist/ssr"
import type { PortalMe, PortalProperty } from "@waste/contracts/portal"

import { useApiClient, useApiSession } from "@/components/platform/api-session-store"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { RestrictedWorkspaceShell } from "@/components/waste/restricted-workspace-shell"
import { get, listAll } from "@/lib/api/client"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import { portalRolesSentence } from "@/lib/api/portal-session"

export function PortalHome() {
  const { portal } = useApiSession()
  return portal ? <PortalOnApi /> : <RestrictedWorkspaceShell persona="citizen" />
}

type PortalRead = { status: "loading" } | { status: "failed"; sentence: string } | { status: "ready"; me: PortalMe; properties: PortalProperty[] }

function PortalOnApi() {
  const { signOut } = useApiSession()
  const client = useApiClient()
  const [read, setRead] = useState<PortalRead>({ status: "loading" })
  const signedIn = client !== null

  useEffect(() => {
    if (!signedIn || client === null) return
    let current = true
    Promise.all([get<PortalMe>(client, "/portal/me"), listAll<PortalProperty>(client, "/portal/properties")]).then(
      ([me, properties]) => current && setRead({ status: "ready", me, properties }),
      (error: unknown) => current && setRead({ status: "failed", sentence: problemSentence(problemOfError(error)) }),
    )
    return () => {
      current = false
    }
    // One read per signed-in session: a refreshed token is the same person.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the client changes on every refresh
  }, [signedIn])

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6">
        <header className="flex items-center justify-between gap-3">
          <div>
            <p className="text-lg font-semibold leading-tight">{read.status === "ready" ? read.me.customer.name : "Customer portal"}</p>
            {read.status === "ready" && (
              <p className="text-sm text-muted-foreground">
                {read.me.company.name} · {read.me.account.email}
              </p>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>
            <SignOut aria-hidden />
            Sign out
          </Button>
        </header>
        {read.status === "loading" && <p className="py-8 text-center text-sm text-muted-foreground">Reading your properties…</p>}
        {read.status === "failed" && (
          <Alert variant="destructive">
            <Warning aria-hidden />
            <AlertTitle>Your portal could not be read</AlertTitle>
            <AlertDescription>{read.sentence}. Reload the page to try again.</AlertDescription>
          </Alert>
        )}
        {read.status === "ready" && (
          <section className="space-y-3">
            <h2 className="text-base font-semibold">Your properties</h2>
            {read.properties.length === 0 ? (
              <p className="text-sm text-muted-foreground">No property is yours today. If that is wrong, contact {read.me.company.name}.</p>
            ) : (
              <ul className="space-y-2">
                {read.properties.map((property) => (
                  <li key={property.id} className="flex items-start gap-3 rounded-xl border border-border p-4">
                    <House className="mt-0.5 size-5 text-primary-text" weight="duotone" aria-hidden />
                    <div className="min-w-0">
                      <p className="font-medium">{property.name}</p>
                      <p className="text-sm text-muted-foreground">{property.address}</p>
                      <p className="text-xs text-muted-foreground">{portalRolesSentence(property.roles)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
