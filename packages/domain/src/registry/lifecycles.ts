// The Registry's status lifecycles (#726, `../lifecycle`): which status a
// customer, a product or an agreement may be moved to from the one it has.
//
// A customer is active or inactive, and either is undone by the other. A
// product is written as a draft, offered once active, and withdrawn as
// inactive, from where it may be offered again; never back to draft. An
// agreement is written as a draft before it is signed, signed as active, and
// cancelled from either; a cancelled agreement is final, and it takes no
// further change: no edit, no termination and no new subscription, since
// nothing it says will be delivered (`AGREEMENT_STATUSES_TAKING_CHANGES`).
import type { Lifecycle } from "../lifecycle"
import { anyToAny } from "../lifecycle"
import { CUSTOMER_STATUSES, type AgreementStatus, type CustomerStatus, type ProductStatus } from "./vocabulary"

export const CUSTOMER_LIFECYCLE: Lifecycle<CustomerStatus> = anyToAny(CUSTOMER_STATUSES)

export const PRODUCT_LIFECYCLE: Lifecycle<ProductStatus> = { draft: ["active"], active: ["inactive"], inactive: ["active"] }

export const AGREEMENT_LIFECYCLE: Lifecycle<AgreementStatus> = { draft: ["active", "cancelled"], active: ["cancelled"], cancelled: [] }

/** The agreement statuses that are still edited, terminated and subscribed under: every one but cancelled. */
export const AGREEMENT_STATUSES_TAKING_CHANGES = ["draft", "active"] as const satisfies readonly AgreementStatus[]

/** Whether an agreement in `status` is still edited, terminated and subscribed under. */
export const agreementTakesChanges = (status: string): boolean => (AGREEMENT_STATUSES_TAKING_CHANGES as readonly string[]).includes(status)
