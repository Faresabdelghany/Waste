// The driver door as the Driver App calls it (Issue #145): its two readers and
// the one write, over the web's one client (lib/api/client.ts), the shapes
// imported as types only. `GET /driver/me` is the start screen — the driver,
// the open Session, the routes the door bounds (ready or active, or completed
// today) and the lists a start and an unload pick from (#144) — and `GET
// /driver/routes/:id` the route screen, its stops in `sequence` with their
// places joined; `POST /driver/commands` takes the Command Queue's batch.
//
// A photo's bytes (O1 of #290): `POST /driver/uploads` names
// the object's key and signs an upload URL for it, and the bytes go to that
// URL — Storage, another origin than the API's, and no token of the API's
// with them, the URL being the permission (`putObject`, lib/api/storage.ts).
import type { DriverCommandBatchOutcome, DriverMe, DriverRouteDetail, DriverRoutePath } from "@waste/contracts/driver-commands"
import type { ProofUpload, ProofUploadRequest } from "@waste/contracts/proof-objects"

import { command, get, UNREACHABLE_STATUS, type ApiClient } from "@waste/client/client"
import type { Timers } from "@waste/client/timers"
import type { PilotCommand } from "./commands"

export const readDriverMe = (client: ApiClient): Promise<DriverMe> => get<DriverMe>(client, "/driver/me")

export const readDriverRoute = (client: ApiClient, id: string): Promise<DriverRouteDetail> => get<DriverRouteDetail>(client, `/driver/routes/${encodeURIComponent(id)}`)

/** The road of the route's active Plan, for the map. */
export const readDriverRoutePath = (client: ApiClient, id: string): Promise<DriverRoutePath> => get<DriverRoutePath>(client, `/driver/routes/${encodeURIComponent(id)}/path`)

export const sendCommands = (client: ApiClient, commands: readonly PilotCommand[]): Promise<DriverCommandBatchOutcome> => command<DriverCommandBatchOutcome>(client, "/driver/commands", { commands })

export const signProofUpload = (client: ApiClient, request: ProofUploadRequest): Promise<ProofUpload> => command<ProofUpload>(client, "/driver/uploads", request)

/**
 * Whether a failure is the server out of reach rather than its answer: no
 * answer at all (a request past its deadline included), a timeout, a rate
 * limit, or a 5xx — which is also what the web's own proxy (next.config.mjs)
 * answers while the API is down. The queue keeps everything and tries again;
 * the banner says "Can't reach the server".
 */
export function outOfReach(status: number): boolean {
  return status === UNREACHABLE_STATUS || status === 408 || status === 429 || status >= 500
}

/** A call under a deadline of its own: past it the request is aborted, which the client answers as the server out of reach. */
export async function callWithin<Answer>(timers: Timers, client: ApiClient, call: (client: ApiClient) => Promise<Answer>, ms: number): Promise<Answer> {
  const deadline = new AbortController()
  const handle = timers.set(() => deadline.abort(), ms)
  try {
    return await call({ ...client, signal: deadline.signal })
  } finally {
    timers.clear(handle)
  }
}
