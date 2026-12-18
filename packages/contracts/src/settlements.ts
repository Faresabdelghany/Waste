// The Settlement on the wire (Issue #112): "the period calculation and record
// of amounts due to or from a service provider" (CONTEXT.md). The record is
// the row that owns the lines: an assignment's, over a period — the one
// effective-dated resource whose end is required (`validTo: IsoDate`, not
// nullable, `A_PERIOD_ENDS`), since a settlement without an end is not a
// period — with a status its period cannot say (open, calculated, closed) and
// the stamps the status carries, the project's currency, and the
// calculation's totals, frozen at close by the lines standing still. The
// calculation is `SettlementLine`s: one Billable Event of the period served
// under the assignment, priced with the provider price valid on its service
// date, or unpriced — the price, the unit price and the net null together —
// when no price of the assignment covers the product on the day, which blocks
// `close`. No VAT: a settlement is a calculation between two businesses, and
// the provider's invoice to the company is the provider's document. The
// history is `SettlementEvent`, a ledger row per `calculate`, `close` and
// `reopen` carrying the snapshot after it and, on a reopening, its reason.
//
// `POST /settlements` opens one for an assignment over a period; `calculate`
// and `close` say nothing (the `AlertAcknowledge` shape: a body with a member
// is refused); `reopen` gives its reason, which the history keeps. The
// machine is the domain's (@waste/domain/finance/transitions); a command
// already done answers 200 without a write. A Service Provider's manager
// reads its own settlements and their lines through the list, bounded by the
// route.
//
// A closed settlement's statement (#291 C25) is `SettlementStatement`: the
// document the provider is told, issued once per close by the worker's
// consumer of `settlement-closed` under the company's self-billing series
// (`SB-3`), with the settlement's lines and both parties frozen on it, since
// a recalculation after a reopening replaces the lines and either party may
// be renamed. A reopened settlement's statement stays, `superseded`; the next
// close issues the next one.
import { LABEL_IS_THE_NUMBER } from "@waste/domain/finance/invoices"
import { settlementStatementLabel } from "@waste/domain/numbering"
import { A_PERIOD_ENDS, PRICED_TOGETHER, pricedWhole } from "@waste/domain/finance/settlements"
import { validityOrdered } from "@waste/domain/periods"
import * as z from "zod"

import { Country, Currency } from "./codes"
import { IsoDate, IsoDateTime } from "./dates"
import { SettlementEventKind, SettlementStatus } from "./finance"
import { Id } from "./ids"
import { PageRequest } from "./pagination"
import { ProjectScopedListQuery } from "./queries"
import { Minor, NonNegativeInt, NonNegativeMinor, PositiveInt, recorded, stamped } from "./resource"
import { Paragraph } from "./text"
import { endsAfterItStarts } from "./validity"

/** The end of a settlement's period, required: the sentence for a missing one, zod's own for a malformed day. */
const SettlementEnd = z.iso.date({ error: (issue) => (issue.input === undefined || issue.input === null ? A_PERIOD_ENDS : undefined) })

export const Settlement = z
  .object({
    ...stamped,
    projectId: Id,
    /** Whose period it settles; the provider and the area through it. */
    serviceAreaAssignmentId: Id,
    status: SettlementStatus,
    /** The project's. */
    currency: Currency,
    calculatedAt: IsoDateTime.nullable(),
    closedAt: IsoDateTime.nullable(),
    closedBy: Id.nullable(),
    /** The calculation's totals; frozen at close. */
    lineCount: NonNegativeInt,
    netMinor: Minor,
    /** The first day of the period. */
    validFrom: IsoDate,
    /** The first day after it; required, the one effective-dated resource whose end is. */
    validTo: SettlementEnd,
  })
  .refine(validityOrdered, endsAfterItStarts)
export type Settlement = z.infer<typeof Settlement>

const pricedTogether = { message: PRICED_TOGETHER, path: ["serviceProviderPriceId"] }

export const SettlementLine = z
  .object({
    ...stamped,
    settlementId: Id,
    billableEventId: Id,
    /** The provider price valid on the event's service date; null when none covers the product on the day, which blocks close. */
    serviceProviderPriceId: Id.nullable(),
    quantity: PositiveInt,
    unitPriceMinor: NonNegativeMinor.nullable(),
    /** Negative on a reversal's line. */
    netMinor: Minor.nullable(),
  })
  .refine(pricedWhole, pricedTogether)
export type SettlementLine = z.infer<typeof SettlementLine>

/** One row of a settlement's history: what was done, the status and the totals after it, the reason of a reopening, and who did it. */
export const SettlementEvent = z.object({
  ...recorded,
  settlementId: Id,
  kind: SettlementEventKind,
  /** The settlement's status after the event. */
  status: SettlementStatus,
  lineCount: NonNegativeInt,
  netMinor: Minor,
  /** On a reopening: why. */
  reason: Paragraph.nullable(),
  recordedBy: Id,
})
export type SettlementEvent = z.infer<typeof SettlementEvent>

/** A settlement with its lines, by event. */
export const SettlementDetail = Settlement.safeExtend({ lines: z.array(SettlementLine) })
export type SettlementDetail = z.infer<typeof SettlementDetail>

/**
 * One line of a settlement as the work it pays for (`GET
 * /settlements/:id/work`): the event's day, the route it was served on and
 * the product's name, beside the line's own figures. A provider's account
 * reads no billable event, route list or product, so the line names them;
 * nothing of the event's customer, its customer price or its invoice is here.
 */
export const SettlementWorkLine = z.object({
  id: Id,
  billableEventId: Id,
  serviceDate: IsoDate,
  /** The route the event was served on, a reversal's through the event it undoes; null for none. */
  routeId: Id.nullable(),
  /** `RC-1012`. */
  routeLabel: z.string().nullable(),
  /** The product's name; a reversal's through the event it undoes. */
  productName: z.string().nullable(),
  quantity: PositiveInt,
  /** A weight charge's kilograms; null for any other event. */
  weightKg: PositiveInt.nullable(),
  serviceProviderPriceId: Id.nullable(),
  unitPriceMinor: NonNegativeMinor.nullable(),
  /** Negative on a reversal's line. */
  netMinor: Minor.nullable(),
  /** A reversal gives back an earlier event's amount. */
  reversal: z.boolean(),
})
export type SettlementWorkLine = z.infer<typeof SettlementWorkLine>

/** `GET /settlements/:id/work`: the settlement's lines as the work they pay for, in the order the detail lists them. */
export const SettlementWork = z.object({ settlementId: Id, lines: z.array(SettlementWorkLine) })
export type SettlementWork = z.infer<typeof SettlementWork>

/** `POST /settlements`: the assignment and the period, both days given; the project is the assignment's and the currency the project's. */
export const SettlementCreate = z
  .strictObject({
    serviceAreaAssignmentId: Id,
    validFrom: IsoDate,
    validTo: SettlementEnd,
  })
  .refine(validityOrdered, endsAfterItStarts)
export type SettlementCreate = z.infer<typeof SettlementCreate>

/** `POST /settlements/:id/calculate`: nothing to say; a body with a member is refused. */
export const SettlementCalculate = z.strictObject({})
export type SettlementCalculate = z.infer<typeof SettlementCalculate>

/** `POST /settlements/:id/close`: likewise. */
export const SettlementClose = z.strictObject({})
export type SettlementClose = z.infer<typeof SettlementClose>

/** `POST /settlements/:id/reopen`: why, which the history keeps. */
export const SettlementReopen = z.strictObject({ reason: Paragraph })
export type SettlementReopen = z.infer<typeof SettlementReopen>

export const SettlementListQuery = ProjectScopedListQuery.extend({
  serviceAreaAssignmentId: Id.optional(),
  /** The settlements of every assignment naming this provider. */
  serviceProviderId: Id.optional(),
  status: SettlementStatus.optional(),
  /** The day the period is read against. */
  validOn: IsoDate.optional(),
})
export type SettlementListQuery = z.infer<typeof SettlementListQuery>

export const SettlementEventListQuery = PageRequest.extend({
  kind: SettlementEventKind.optional(),
})
export type SettlementEventListQuery = z.infer<typeof SettlementEventListQuery>

/** One settled event as its statement froze it: the product's invoice name, its day, and the amounts the settlement priced it at. */
export const SettlementStatementLine = z.object({
  billableEventId: Id,
  description: z.string(),
  serviceDate: IsoDate,
  quantity: PositiveInt,
  unitPriceMinor: NonNegativeMinor,
  /** Negative on a reversal's line. */
  netMinor: Minor,
  /** A reversal gives back an earlier event's amount. */
  reversal: z.boolean(),
  /** A weight charge's kilograms; null for any other event. */
  weightKg: PositiveInt.nullable(),
})
export type SettlementStatementLine = z.infer<typeof SettlementStatementLine>

/** The parties as they stood when the statement was issued: the provider who supplied the work, the company that issued the statement on its behalf, and the award. */
export const SettlementStatementParties = z.object({
  provider: z.object({ legalName: z.string(), registrationNumber: z.string(), country: Country }),
  company: z.object({ legalName: z.string(), registrationNumber: z.string(), vatNumber: z.string().nullable(), postalAddress: z.string().nullable() }),
  serviceArea: z.object({ code: z.string(), name: z.string() }),
})
export type SettlementStatementParties = z.infer<typeof SettlementStatementParties>

const statementLabelIsTheNumber = { message: LABEL_IS_THE_NUMBER, path: ["label"] }

/** A closed settlement's statement, as issued and never changed. */
export const SettlementStatement = z
  .object({
    ...recorded,
    projectId: Id,
    settlementId: Id,
    /** The company's self-billing series, unbroken. */
    number: PositiveInt,
    /** `SB-3`: the number under the series' prefix. */
    label: z.string(),
    /** The day the settlement was closed, on its project's clock. */
    issuedOn: IsoDate,
    /** The period's first and last day, both inside it. */
    periodFrom: IsoDate,
    periodTo: IsoDate,
    currency: Currency,
    lineCount: NonNegativeInt,
    netMinor: Minor,
    /** Who closed the settlement. */
    closedBy: Id,
    /** The `settlement-closed` event it was issued from. */
    sourceEventId: Id,
    /** The settlement was reopened after this close: a later statement, or none yet, is the one that stands. */
    superseded: z.boolean(),
    parties: SettlementStatementParties,
    lines: z.array(SettlementStatementLine),
  })
  .refine((statement) => statement.label === settlementStatementLabel(statement.number), statementLabelIsTheNumber)
export type SettlementStatement = z.infer<typeof SettlementStatement>
