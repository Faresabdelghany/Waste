"use client"

// Improve's own page, for the modules that are no page of their own
// (lib/url/improve-address.ts). In fixture mode it is the prototype's
// workspace, Intelligence and Autopilot as its tabs over their fixture
// records. On the Pilot no API read backs them, so their address says they
// are not available yet — the prototype's records are never shown as the
// company's — and an id Improve has no module of says so.

import Link from "next/link"
import { WarningCircle } from "@phosphor-icons/react/dist/ssr"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Breadcrumbs } from "@/components/ui/breadcrumbs"
import { Button } from "@/components/ui/button"
import { CONTENT_FRAME, PageTopBar } from "@/components/page-layout"
import { useApiConfigured } from "@/components/platform/api-session-store"
import { BusinessWorkspace } from "@/components/waste/business-workspace"
import { IMPROVE_LANDING, IMPROVE_PAGE_MODULE_IDS, improveAddress, improveModuleNotFound, moduleNotYetAvailable } from "@/lib/url/improve-address"

export function ImprovePage({ moduleId }: { moduleId: string }) {
  const onApi = useApiConfigured()
  const address = improveAddress(moduleId, { onApi })

  if (!onApi || address.kind === "workspace") {
    return <BusinessWorkspace workspaceId="improve" initialModuleId={moduleId} allowedModuleIds={IMPROVE_PAGE_MODULE_IDS} />
  }

  const notice =
    address.kind === "not-yet"
      ? { crumb: address.spec.label, ...moduleNotYetAvailable(address.spec) }
      : { crumb: moduleId, ...improveModuleNotFound(moduleId) }

  return (
    <div className={`m-2 flex min-w-0 flex-1 flex-col overflow-hidden ${CONTENT_FRAME}`} data-testid="improve-module-unavailable">
      <header>
        <PageTopBar>
          <Breadcrumbs items={[{ label: "Dashboard", href: IMPROVE_LANDING }, { label: notice.crumb }]} />
        </PageTopBar>
      </header>
      <div className="min-w-0 flex-1 overflow-y-auto p-4">
        <Alert>
          <WarningCircle />
          <AlertTitle>{notice.title}</AlertTitle>
          <AlertDescription>
            <p>{notice.description}</p>
            <Button asChild variant="outline" size="sm" className="mt-1">
              <Link href={IMPROVE_LANDING}>Open the Dashboard</Link>
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    </div>
  )
}
