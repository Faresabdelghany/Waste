// A route's messages on the Driver App (O24 of #290): the thread of a route
// assigned to the driver, read from `GET /driver/routes/:id/messages`, and the
// driver's word to the office, `POST /driver/routes/:id/messages`, under an id
// the device mints — a UUIDv7, as a command's is — so a send tried again over
// a lost answer is answered as the message already written. When a word goes,
// and where it waits until the API takes it, is the outbox's
// (message-outbox.ts).
import type { RouteMessage } from "@waste/contracts/route-messages"
import { routeMessageIssue } from "@waste/domain/execution/route-messages"
import { formatLongDay } from "@waste/domain/days"
import { mintedAt } from "@waste/domain/ids"

import { get, post, type ApiClient } from "@waste/client/client"
import { dayIn, timeOn } from "@waste/client/clock"

export const readDriverRouteMessages = (client: ApiClient, routeId: string): Promise<RouteMessage[]> => get<RouteMessage[]>(client, `/driver/routes/${encodeURIComponent(routeId)}/messages`)

export const sendDriverRouteMessage = (client: ApiClient, routeId: string, message: { id: string; body: string }): Promise<RouteMessage> =>
  post<RouteMessage>(client, `/driver/routes/${encodeURIComponent(routeId)}/messages`, { id: message.id, body: message.body.trim() }).then((answer) => answer.body)

export const sendable = (text: string): boolean => routeMessageIssue(text) === null

export const authorLine = (message: Pick<RouteMessage, "author" | "senderName">): string => (message.author === "driver" ? "You" : message.senderName)

/** Who at the office wrote, where the message is met away from its thread: "Olivia, the office". */
export const officeLine = (message: Pick<RouteMessage, "senderName">): string => `${message.senderName.split(" ")[0]}, the office`

/** What waits to be sent, over the thread: the message itself says where it is kept. */
export const MESSAGE_SAVED = "1 message saved"

/** When a message was sent, on the route's project's clock (#781): `10:30`, its day being its heading's. */
export const sentAt = (message: Pick<RouteMessage, "recordedAt">, timeZone: string | undefined): string => timeOn(message.recordedAt, timeZone)

/** When a word still on the phone was written, which its id says. */
export const writtenAt = (message: { id: string }, timeZone: string | undefined): string => timeOn(new Date(mintedAt(message.id)).toISOString(), timeZone)

export type MessageDay = { day: string; label: string; messages: RouteMessage[] }

/** The thread by the day each message was sent on, on the project's clock. */
export function messageDays(thread: readonly RouteMessage[], timeZone: string | undefined): MessageDay[] {
  const days: MessageDay[] = []
  for (const message of thread) {
    const day = dayIn(new Date(message.recordedAt), timeZone)
    if (days.at(-1)?.day !== day) days.push({ day, label: formatLongDay(day), messages: [] })
    days.at(-1)?.messages.push(message)
  }
  return days
}

/** The office's messages the driver has not seen: those after the last one shown to them, or after their own last word where none has been. */
export function unseenMessages(thread: readonly Pick<RouteMessage, "id" | "author">[], seenId: string | undefined): number {
  const seen = thread.findLastIndex((message) => message.id === seenId || message.author === "driver")
  return thread.length - 1 - seen
}
