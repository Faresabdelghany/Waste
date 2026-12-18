import { Suspense } from "react"
import { redirect } from "next/navigation"

import { ImprovePage } from "@/components/insight/improve-page"
import { OfficeShell } from "@/components/office-shell"
import { improveAddress } from "@/lib/url/improve-address"

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

type ImprovePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// Improve's address (lib/url/improve-address.ts): a bare /improve, Performance
// and Imports open their own pages; Intelligence and Autopilot, and an id
// Improve has no module of, are said on Improve's own page (ImprovePage),
// which knows whether the API is on.
export default async function Page({ searchParams }: ImprovePageProps) {
  const { module } = await searchParams
  const moduleId = typeof module === "string" ? module : undefined
  const address = improveAddress(moduleId, { onApi: false })
  if (address.kind === "page") redirect(address.href)

  return (
    <OfficeShell>
      <Suspense fallback={null}>
        <ImprovePage moduleId={address.moduleId} />
      </Suspense>
    </OfficeShell>
  )
}
