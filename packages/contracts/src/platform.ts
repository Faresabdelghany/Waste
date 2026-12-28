// The platform's own surface on the wire (ADR-0015): the Companies, as a
// Platform Operator reads and adds them. A Company here is its identity, how
// many Projects it has and who its primary Company Administrator is; the
// invoice identity stays the company's own (`organisation.ts`). A company is
// made with that administrator, as `insertCompany` (@waste/db) writes it, so
// none is ever without a way in; its Projects are added inside it, or the
// first beside it.
import { COMPANY_STATUSES, USER_STATUSES } from "@waste/domain/access/vocabulary"
import { changesSomething } from "@waste/domain/requests"
import * as z from "zod"

import { Country, Currency, KnownTimezone, Language } from "./codes"
import { NonNegativeInt, somethingToChange, stamped } from "./resource"
import { Label } from "./text"

export const PlatformCompany = z.object({
  ...stamped,
  name: Label,
  legalName: Label,
  registrationNumber: Label,
  country: Country,
  /** Null for a company made before companies had one, until it is set. */
  language: Language.nullable(),
  status: z.enum(COMPANY_STATUSES),
  projectCount: NonNegativeInt,
  /** The company's protected last way in; `invited` until a Login is bound to the account. */
  primaryAdministrator: z.object({ fullName: Label, email: z.email(), status: z.enum(USER_STATUSES) }).nullable(),
})
export type PlatformCompany = z.infer<typeof PlatformCompany>

/** `POST /platform/companies`: the company and its primary administrator, with a first Project where the caller names one. */
export const PlatformCompanyCreate = z.strictObject({
  name: Label,
  legalName: Label,
  /** As the company registry spells it; unique per country. */
  registrationNumber: Label,
  country: Country,
  language: Language,
  project: z.strictObject({ name: Label, kind: Label, language: Language, currency: Currency, timezone: KnownTimezone }).optional(),
  administrator: z.strictObject({ fullName: Label, email: z.email() }),
})
export type PlatformCompanyCreate = z.infer<typeof PlatformCompanyCreate>

/** Whether the administrator's invitation was e-mailed (ADR-0017), and where it was not, why: the sentence the screen shows beside the company it kept. */
export const InvitationDelivery = z.object({ sent: z.boolean(), reason: z.string().nullable() })
export type InvitationDelivery = z.infer<typeof InvitationDelivery>

/** The 201 of `POST /platform/companies`: the company, and what became of its administrator's invitation e-mail, sent once the company was written. */
export const PlatformCompanyCreated = PlatformCompany.extend({ invitation: InvitationDelivery })
export type PlatformCompanyCreated = z.infer<typeof PlatformCompanyCreated>

/** The one-time token of an administrator's invitation link, which the office app spells as its own `/invitation#token_hash=…`: spent when the password is chosen, and ended by the next link made or invitation sent. */
export const PlatformInvitationLink = z.object({ tokenHash: z.string().min(1) })
export type PlatformInvitationLink = z.infer<typeof PlatformInvitationLink>

/** What an operator may change about a company: its identity, and where it stands, which no rule moves on its own. */
export const PlatformCompanyPatch = z
  .strictObject({ name: Label.optional(), legalName: Label.optional(), registrationNumber: Label.optional(), language: Language.optional(), status: z.enum(COMPANY_STATUSES).optional() })
  .refine(changesSomething, somethingToChange)
export type PlatformCompanyPatch = z.infer<typeof PlatformCompanyPatch>
