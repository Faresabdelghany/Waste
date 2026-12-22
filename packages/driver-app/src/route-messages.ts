// A route's messages on the Driver App (O24 of #290): the thread of a route
// assigned to the driver, read from `GET /driver/routes/:id/messages`, and the
// driver's word to the office, `POST /driver/routes/:id/messages`, under an id
// the device mints — a UUIDv7, as a command's is — so a send tried again over
// a lost answer is answered as the message already written. A message is sent
// while the device reaches the API; it is not queued offline, and nothing is
// shown that the server has not answered: the box keeps the text until the
// API took it.
import type { RouteMessage } from "@waste/contracts/route-messages"
import { routeMessageIssue } from "@waste/domain/execution/route-messages"
import { ID_RANDOM_BYTES, mintId } from "@waste/domain/ids"

import { get, post, type ApiClient } from "@waste/client/client"
import { dayAndTimeOn } from "@waste/client/clock"

import { browserRandom } from "./commands"

export const readDriverRouteMessages = (client: ApiClient, routeId: string): Promise<RouteMessage[]> => get<RouteMessage[]>(client, `/driver/routes/${encodeURIComponent(routeId)}/messages`)

/** A message's id, minted on the device: the key a send tried again is the same message by. */
export const mintMessageId = (now = Date.now(), fill: (bytes: Uint8Array) => Uint8Array = browserRandom): string => mintId(now, fill(new Uint8Array(ID_RANDOM_BYTES)))

export const sendDriverRouteMessage = (client: ApiClient, routeId: string, message: { id: string; body: string }): Promise<RouteMessage> =>
  post<RouteMessage>(client, `/driver/routes/${encodeURIComponent(routeId)}/messages`, { id: message.id, body: message.body.trim() }).then((answer) => answer.body)

export const sendable = (text: string): boolean => routeMessageIssue(text) === null

export const authorLine = (message: Pick<RouteMessage, "author" | "senderName">): string => (message.author === "driver" ? "You" : `Office · ${message.senderName}`)

/** When a message was sent, on the route's project's clock (#781), as the office's thread tells it: `13 Dec, 10:30`. */
export const sentAt = (message: Pick<RouteMessage, "recordedAt">, timeZone: string | undefined): string => dayAndTimeOn(message.recordedAt, timeZone)

/** The office's messages the driver has not seen: those after the last one shown to them, or after their own last word where none has been. */
export function unseenMessages(thread: readonly Pick<RouteMessage, "id" | "author">[], seenId: string | undefined): number {
  const seen = thread.findLastIndex((message) => message.id === seenId || message.author === "driver")
  return thread.length - 1 - seen
}
