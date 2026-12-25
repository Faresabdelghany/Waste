"use client"

// One read of the portal's API for a signed-in customer (#383): asked once per
// `key` and session, since a refreshed token is the same person and must not
// blank the page. An answer to a key no longer asked for is dropped.
import { useEffect, useState } from "react"

import { useApiClient } from "@/components/platform/api-session-store"
import type { ApiClient } from "@/lib/api/client"
import { problemOfError, problemSentence } from "@/lib/api/problem"

export type PortalRead<T> = { status: "loading" } | { status: "failed"; sentence: string } | { status: "ready"; value: T }

export function usePortalRead<T>(key: string, read: (client: ApiClient) => Promise<T>): PortalRead<T> {
  const client = useApiClient()
  const signedIn = client !== null
  const [answered, setAnswered] = useState<{ key: string; read: PortalRead<T> } | null>(null)

  useEffect(() => {
    if (client === null) return
    let current = true
    read(client).then(
      (value) => current && setAnswered({ key, read: { status: "ready", value } }),
      (error: unknown) => current && setAnswered({ key, read: { status: "failed", sentence: problemSentence(problemOfError(error)) } }),
    )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the read, and the client changes on every token refresh
  }, [signedIn, key])

  return answered?.key === key ? answered.read : { status: "loading" }
}
