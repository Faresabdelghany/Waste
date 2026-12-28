// The wire of the Pickup Exceptions (Issue #293, M5a): a company's
// contaminant codes, and a place's exception history: the stops missed or
// tagged there (@waste/domain/execution/pickup-exceptions). The routes are
// apps/api/src/routes/pickup-exceptions.ts.
//
// A code is master data, its `code` a stable slug like a fraction's key and
// its fractions a set: named on the create, replaced whole through `PUT
// /contaminant-codes/{id}/fractions`, as a station's are.
import { CONTAMINANT_CODE_FRACTIONS_MAX, PICKUP_EXCEPTION_HISTORY_MAX } from "@waste/domain/execution/pickup-exceptions"
import { CONTAMINANT_CODE_STATUSES } from "@waste/domain/execution/vocabulary"
import { EACH_FRACTION_ONCE } from "@waste/domain/registry/catalogue"
import { eachOnce } from "@waste/domain/requests"
import * as z from "zod"

import { IsoDate } from "./dates"
import { PickupOrigin, PickupReason, PickupService, PickupStatus } from "./execution"
import { Id } from "./ids"
import { PageRequest } from "./pagination"
import { resourceBodies, stamped } from "./resource"
import { Label, Slug } from "./text"

/** A contaminant code's: in use, or retired from new tags while the stops tagged with it keep it. */
export const ContaminantCodeStatus = z.enum(CONTAMINANT_CODE_STATUSES)
export type ContaminantCodeStatus = z.infer<typeof ContaminantCodeStatus>

/** The fractions a code applies to: each once, at most every fraction a company would keep. */
const FractionIds = z.array(Id).max(CONTAMINANT_CODE_FRACTIONS_MAX).refine((ids) => eachOnce(ids), { message: EACH_FRACTION_ONCE })

export const ContaminantCode = z.object({
  ...stamped,
  /** The stable slug a report and an integration quote; unique per company. */
  code: Slug(),
  /** What a person reads; unique per company. */
  name: Label,
  status: ContaminantCodeStatus,
  /** The fractions it applies to; none is every fraction. */
  wasteFractionIds: z.array(Id),
})
export type ContaminantCode = z.infer<typeof ContaminantCode>

/** A patch takes the name and the status: the code is the slug the rest of the system quotes, and a code that needs another one is another code; the fractions are a set, `PUT …/fractions`. */
const contaminantCodeBodies = resourceBodies(
  {
    code: Slug(),
    name: Label,
    status: ContaminantCodeStatus.default("active"),
    wasteFractionIds: FractionIds.default([]),
  },
  { createOnly: { code: true, wasteFractionIds: true } },
)

export const ContaminantCodeCreate = contaminantCodeBodies.create
export type ContaminantCodeCreate = z.infer<typeof ContaminantCodeCreate>

export const ContaminantCodePatch = contaminantCodeBodies.patch
export type ContaminantCodePatch = z.infer<typeof ContaminantCodePatch>

/** `PUT /contaminant-codes/:id/fractions`: the whole set; empty is every fraction. */
export const ContaminantCodeFractionsSet = z.strictObject({ wasteFractionIds: FractionIds })
export type ContaminantCodeFractionsSet = z.infer<typeof ContaminantCodeFractionsSet>

export const ContaminantCodeListQuery = PageRequest.extend({ status: ContaminantCodeStatus.optional() })
export type ContaminantCodeListQuery = z.infer<typeof ContaminantCodeListQuery>

/** One Pickup Exception at a place: the stop, what it was missed or tagged for, and the proof that recorded it. */
export const PickupException = z.object({
  pickupId: Id,
  routeId: Id,
  projectId: Id,
  serviceDate: IsoDate,
  status: PickupStatus,
  reason: PickupReason.nullable(),
  contaminantCodeId: Id.nullable(),
  origin: PickupOrigin,
  service: PickupService,
  propertyId: Id.nullable(),
  /** The latest proof recording the outcome — the driver's, or the office's correction; null where none was recorded. */
  evidenceProofId: Id.nullable(),
})
export type PickupException = z.infer<typeof PickupException>

/** A place's exception history: newest service date first, from `from` on, at most `PICKUP_EXCEPTION_HISTORY_MAX`, and whether more were left out. */
export const PickupExceptionHistory = z.object({
  items: z.array(PickupException).max(PICKUP_EXCEPTION_HISTORY_MAX),
  truncated: z.boolean(),
})
export type PickupExceptionHistory = z.infer<typeof PickupExceptionHistory>

export const PickupExceptionHistoryQuery = z.strictObject({
  /** The first service date read; absent reads the 365 days before the project's today. */
  from: IsoDate.optional(),
})
export type PickupExceptionHistoryQuery = z.infer<typeof PickupExceptionHistoryQuery>
