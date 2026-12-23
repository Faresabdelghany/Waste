// The Driver App's commands (Issue #145, decided on #125; O1, O2 and O8
// of #290, M11 and M23 of #293): the driver door's kinds, each an
// envelope of `@waste/contracts/driver-commands`, imported as a type only, so
// no zod reaches the browser (CLAUDE.md, contracts). The door parses each
// body against its kind and answers a shape mistake as that command's
// rejection, so nothing here validates: the browser sends and the server
// decides (ADR-0004).
//
// The ids. A command's id is its idempotency key and the id of the row it
// makes, minted at the tap as a UUIDv7 through @waste/domain/ids over the
// browser's clock and `crypto.getRandomValues`, the way packages/db/src/ids.ts
// supplies them for the server. Each id follows the last (`nextId`), and the
// minter starts after the newest id the queue already holds, so the queue's
// key order is the order of the taps even when the phone's clock ran
// backwards across a reload.
import type { DriverCommand } from "@waste/contracts/driver-commands"
import type { DriverCommandKind } from "@waste/domain/execution/vocabulary"
import type { ImageExtension } from "@waste/domain/storage-objects"
import { ID_RANDOM_BYTES, mintId, nextId } from "@waste/domain/ids"

/** The kinds the Driver App sends: every one the door takes but a signature, which the app does not ask for. */
export type PilotCommandKind = Exclude<DriverCommandKind, "add-signature">

/** One of them, as the door takes it: `{ id, kind, routeId, occurredAt, deviceId, body }`. */
export type PilotCommand = Extract<DriverCommand, { kind: PilotCommandKind }>

/** The kinds whose command names an object in Storage (O1 of #290): its bytes are put there before the command is sent, under the key the API names. */
export const OBJECT_KINDS = ["add-photo"] as const
export type ObjectKind = (typeof OBJECT_KINDS)[number]

/** A photo's bytes as the screen made them. */
export type ProofBytes = { extension: ImageExtension; contentType: string; bytes: ArrayBuffer }

/** The kilograms or litres typed on the pad as the door takes them, or undefined where nothing is: whole, "120,5" read off a scale being 121. What is sent is what the page then shows. */
export function wholeAmount(typed: string): number | undefined {
  return typed === "" ? undefined : Math.round(Number(typed.replace(",", ".")))
}

/** The digits a scale gives after the comma. */
const DECIMALS = 2

/** What the pad holds after one more key: no zero in front, one comma, and no more than `digits` digits before it. */
export function typeKey(typed: string, key: string, digits: number): string {
  if (key === "del") return typed.slice(0, -1)
  const [whole = "", decimals] = typed.split(",")
  if (key === ",") return decimals === undefined ? `${whole === "" ? "0" : whole},` : typed
  if (decimals !== undefined) return decimals.length < DECIMALS ? `${typed}${key}` : typed
  if (whole === "0") return key
  return whole.length < digits ? `${typed}${key}` : typed
}

export type PilotBody<Kind extends PilotCommandKind> = Extract<PilotCommand, { kind: Kind }>["body"]

/** The stop a command names, or null for a route-level one. */
export function pickupIdOf(command: { kind: PilotCommandKind; body: object }): string | null {
  const pickupId = (command.body as { pickupId?: unknown }).pickupId
  return typeof pickupId === "string" ? pickupId : null
}

export type CommandIdSource = {
  now?: () => number
  fill?: (bytes: Uint8Array) => Uint8Array
  /** The newest id already queued: every id minted here comes after it. */
  after?: string
}

/** The browser's random bytes: what a surface with no `crypto` of its own (the phone's engine) hands its own source in place of. */
export const browserRandom = (bytes: Uint8Array): Uint8Array => crypto.getRandomValues(bytes as Uint8Array<ArrayBuffer>)

export function createCommandIds({ now = Date.now, fill = browserRandom, after }: CommandIdSource = {}): () => string {
  let previous = after
  return () => {
    const random = fill(new Uint8Array(ID_RANDOM_BYTES))
    const id = previous === undefined ? mintId(now(), random) : nextId(previous, now(), random)
    previous = id
    return id
  }
}
