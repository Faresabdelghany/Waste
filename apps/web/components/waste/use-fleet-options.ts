"use client"

// The fleet forms' options for a Service Provider's account (`GET
// /fleet/options`): read once its own vehicle or driver form needs them,
// never for an office account, whose forms pick from the modules it reads.
import type { FleetOptions } from "@waste/contracts/fleet"
import { useEffect, useState } from "react"

import { useApiClient } from "@/components/platform/api-session-store"
import { get } from "@/lib/api/client"

export function useFleetOptions(wanted: boolean): FleetOptions | null {
  const client = useApiClient()
  const [options, setOptions] = useState<FleetOptions | null>(null)
  useEffect(() => {
    if (!wanted || client === null || options !== null) return
    let live = true
    get<FleetOptions>(client, "/fleet/options").then(
      (read) => {
        if (live) setOptions(read)
      },
      () => {
        // Unread, the pickers offer nothing and the API refuses at the field: nothing to tell beyond that.
      },
    )
    return () => {
      live = false
    }
  }, [client, options, wanted])
  return options
}
