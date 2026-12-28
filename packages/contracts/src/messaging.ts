// Messaging on the wire (O16 of #290): the notices the company's own accounts
// are sent, each a row of the delivery log its recipient reads back at
// `GET /me/notices`. Sending is the worker's, through a provider door that is
// log-only until a provider is chosen, so a message is written `queued` and
// read again to learn whether it was sent or failed past its attempts.
import { MESSAGE_CHANNELS, MESSAGE_STATUSES } from "@waste/domain/messaging/vocabulary"
import * as z from "zod"

import { IsoDateTime } from "./dates"
import { Id } from "./ids"
import { NonNegativeInt, stamped } from "./resource"

export const MessageChannel = z.enum(MESSAGE_CHANNELS)
export type MessageChannel = z.infer<typeof MessageChannel>
export const MessageStatus = z.enum(MESSAGE_STATUSES)
export type MessageStatus = z.infer<typeof MessageStatus>

/** One message on the delivery log: what it said, to whom, and how its sending stands. */
export const Message = z.object({
  ...stamped,
  projectId: Id,
  /** The user account it went to. */
  userAccountId: Id,
  channel: MessageChannel,
  /** The address it went to, copied when it was queued. */
  recipient: z.string(),
  subject: z.string().nullable(),
  body: z.string(),
  status: MessageStatus,
  /** How many times the provider was asked to send it. */
  attempts: NonNegativeInt,
  /** The provider that sent it (`log` for the log-only fake), and its id for the message. */
  provider: z.string().nullable(),
  providerMessageId: z.string().nullable(),
  /** Why its last attempt failed. */
  reason: z.string().nullable(),
  sentAt: IsoDateTime.nullable(),
})
export type Message = z.infer<typeof Message>
