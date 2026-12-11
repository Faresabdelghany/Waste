// Commodity sales' closed lists (M25 of #293, #413): a Grade's standing in
// the company's master data, a Bale's standing at its facility, and a Sales
// Contract's. Like every context's lists, the database reads each into its
// `CHECK` (`oneOf`, packages/db/src/schema/checks.ts) and the contracts into a
// `z.enum`, so the two cannot drift.
//
// `BALE_STATUSES` is a bale standing at its facility or voided, never deleted:
// a bale made in error is voided with why, and stops counting from that
// moment. Shipped joins the list with the Shipment (part b), the one writer
// that moves a bale off its facility.
//
// `SALES_CONTRACT_STATUSES` is a contract that stands or one cancelled with
// why: whether a standing contract is in force is read from its period, never
// set; cancelled is for a contract that should never have been, which no
// shipment may draw on.

/** A Grade's standing: offered for new bales and contracts, or retired, which every bale and contract of it keeps. */
export const COMMODITY_GRADE_STATUSES = ["active", "inactive"] as const
/** A Bale's standing: at its facility, or voided with why. */
export const BALE_STATUSES = ["in-stock", "voided"] as const
/** A Sales Contract's standing: it stands, its period saying when it is in force, or it was cancelled with why. */
export const SALES_CONTRACT_STATUSES = ["open", "cancelled"] as const

export type CommodityGradeStatus = (typeof COMMODITY_GRADE_STATUSES)[number]
export type BaleStatus = (typeof BALE_STATUSES)[number]
export type SalesContractStatus = (typeof SALES_CONTRACT_STATUSES)[number]

/** Every list of this module by its name, for the test that walks them. */
export const COMMODITY_VOCABULARIES = {
  COMMODITY_GRADE_STATUSES,
  BALE_STATUSES,
  SALES_CONTRACT_STATUSES,
} as const satisfies Record<string, readonly [string, ...string[]]>
