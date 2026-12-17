// The citizen portal's sign-in (#291 C20, #382): the office's view of a
// Customer's Portal Accounts, the invitation that makes one, and the portal's
// own `GET /portal/me`, who the signed-in Customer is, and the Properties the
// fence lets them see (`GET /portal/properties`, one page at a time). The portal's reads (#383) and requests (#384) add their
// own shapes beside these.
import * as z from "zod"

import { UserStatus } from "./access"
import { Id } from "./ids"
import { IsoDateTime } from "./dates"
import { stamped } from "./resource"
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
