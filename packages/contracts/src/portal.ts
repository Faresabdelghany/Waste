// The citizen portal's sign-in (#291 C20, #382): the office's view of a
// Customer's Portal Accounts, the invitation that makes one, and the portal's
// own `GET /portal/me`, who the signed-in Customer is, and the Properties the
// fence lets them see (`GET /portal/properties`, one page at a time). The
// portal's reads (#383) are shapes of their own beside these: a Property's
// containers and collection days, the Customer's Tickets with what the office
// wrote to them, and their Invoices. Each names what a customer is told and
// leaves out what is the office's: who works a case and its description, who
// issued a document and which run did. The requests (#384) add theirs.
import * as z from "zod"

import { UserStatus } from "./access"
import { Currency } from "./codes"
import { Id } from "./ids"
import { IsoDate, IsoDateTime } from "./dates"
import { InvoiceKind } from "./finance"
import { InvoicePaymentStatus } from "./payments"
import { PublicCollectionDay } from "./public"
import { TicketKind, TicketResolution, TicketStatus } from "./resolution"
import { Minor, NonNegativeTotal, stamped } from "./resource"
import { CustomerKind, PropertyPartyRole } from "./customers"
import { Label, Paragraph } from "./text"

/**
 * A Portal Account: a Customer's way into the portal, one address each. Its
 * status is derived as a User Account's is: `invited` until a Login is bound
 * on first sign-in, `deactivated` while it is switched off, else `active`.
 */
export const PortalAccount = z.object({
  ...stamped,
  customerId: Id,
  /** Stored lowercase: the address the Login signs in with. */
  email: z.email(),
  /** Derived, never stored. */
  status: UserStatus,
  /** When it was switched off; null while it is not. */
  deactivatedAt: IsoDateTime.nullable(),
})
export type PortalAccount = z.infer<typeof PortalAccount>

/** A Customer's Portal Accounts, every one: a household has a few, never a page's worth. */
export const PortalAccounts = z.object({ items: z.array(PortalAccount) })
export type PortalAccounts = z.infer<typeof PortalAccounts>

/** The office's invitation: the address alone, under the customer the path names. */
export const PortalAccountInvite = z.strictObject({
  email: z.email(),
})
export type PortalAccountInvite = z.infer<typeof PortalAccountInvite>

/** A Property the signed-in Customer is a party to today, with the roles they hold there. */
export const PortalProperty = z.object({
  id: Id,
  projectId: Id,
  name: Label,
  address: Paragraph,
  /** The roles the Customer holds at the property today, sorted: owner, payer, tenant, administrator, service contact. */
  roles: z.array(PropertyPartyRole),
})
export type PortalProperty = z.infer<typeof PortalProperty>

/** `GET /portal/me`: the signed-in Customer, their account and their company. The Properties they see are `GET /portal/properties`. */
export const PortalMe = z.object({
  account: z.object({ id: Id, email: z.email() }),
  customer: z.object({ id: Id, kind: CustomerKind, name: Label }),
  company: z.object({ id: Id, name: Label }),
})
export type PortalMe = z.infer<typeof PortalMe>

/** A container standing at one of the Customer's Properties today, for a subscription there. */
export const PortalContainer = z.object({
  id: Id,
  /** The label on the container: `BIN-82014`. */
  label: z.string(),
  /** Its container type's name: `240 L bin`. */
  type: z.string(),
  /** The waste fraction it is for, by name. */
  fraction: z.string(),
  /** The day it was placed there. */
  placedOn: IsoDate,
})
export type PortalContainer = z.infer<typeof PortalContainer>

/** `GET /portal/properties/:id/containers`: every one, by label; an address has a few, never a page's worth. */
export const PortalContainers = z.object({ items: z.array(PortalContainer) })
export type PortalContainers = z.infer<typeof PortalContainers>

/** `GET /portal/properties/:id/collection-days`: the window read and the days in it, each as the public calendar says it. */
export const PortalCollectionDays = z.object({ from: IsoDate, to: IsoDate, days: z.array(PublicCollectionDay) })
export type PortalCollectionDays = z.infer<typeof PortalCollectionDays>

/** A Ticket naming the Customer, as they are told of it. */
export const PortalTicket = z.object({
  id: Id,
  /** `T-8831`: what the customer quotes to the office. */
  label: z.string(),
  kind: TicketKind,
  status: TicketStatus,
  subject: Label,
  occurredAt: IsoDateTime,
  /** What a completed ticket ended in; null otherwise. */
  resolution: TicketResolution.nullable(),
  /** When it was completed or rejected; null while open. */
  closedAt: IsoDateTime.nullable(),
  /** The Property it is about, where that is one the Customer sees today; null otherwise. */
  propertyId: Id.nullable(),
})
export type PortalTicket = z.infer<typeof PortalTicket>

/** What the office wrote to the Customer on a Ticket: its words and when, never who wrote them. */
export const PortalMessage = z.object({ id: Id, body: Paragraph, sentAt: IsoDateTime })
export type PortalMessage = z.infer<typeof PortalMessage>

/** `GET /portal/tickets/:id`: the Ticket with its thread, oldest first. */
export const PortalTicketDetail = PortalTicket.extend({ messages: z.array(PortalMessage) })
export type PortalTicketDetail = z.infer<typeof PortalTicketDetail>

/** An Invoice or credit note the Customer is the payer of; its lines are in its document (`GET /portal/invoices/:id/document`). */
export const PortalInvoice = z.object({
  id: Id,
  label: z.string(),
  kind: InvoiceKind,
  currency: Currency,
  issuedOn: IsoDate,
  dueOn: IsoDate,
  /** The invoice a credit note corrects; null on an invoice. */
  creditsInvoiceId: Id.nullable(),
  /** The total with VAT; a credit note's zero or negative. */
  grossMinor: Minor,
  /** What is still owed on it. */
  outstandingMinor: NonNegativeTotal,
  /** Open, partially paid, paid, overdue or credited; null on a credit note, which nobody pays. */
  paymentStatus: InvoicePaymentStatus.nullable(),
})
export type PortalInvoice = z.infer<typeof PortalInvoice>
