// Pickup Exceptions (Issue #293, M5a): a company's contaminant codes, what
// the wrong waste in a bin is tagged with (@waste/domain/execution/
// pickup-exceptions says which stops are exceptions).
//
// `contaminant_code` is master data like a waste fraction: the company's own
// names for the wrong waste in a bin (`plastic-in-organic`), its `code`
// lowercase and unique, retired by status rather than deleted, since a stop
// names the code it was tagged with (`pickup.contaminant_code_id`, schema/
// execution.ts). `contaminant_code_fraction` narrows a code to the fractions
// it applies to; a code with none applies to every fraction.
import { CONTAMINANT_CODE_STATUSES } from "@waste/domain/execution/vocabulary"
import { text, unique, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { lowercase, oneOf } from "./checks"
import { id, tenant, timestamps } from "./columns"
import { wasteFraction } from "./catalogue"
import { company } from "./organisation"
import { policies } from "./policies"
import { companyReference, tenantIndex, tenantKey, tenantReference, tenantUnique } from "./references"
import { wms } from "./wms"

export const contaminantCode = wms.table(
  "contaminant_code",
  {
    ...id,
    ...tenant,
    ...timestamps,
    /** The stable slug a report and an integration quote: `plastic-in-organic`. */
    code: text().notNull(),
    name: text().notNull(),
    status: text({ enum: CONTAMINANT_CODE_STATUSES }).notNull().default("active"),
  },
  (t) => [companyReference(t, company), tenantUnique(t, t.code), tenantUnique(t, t.name), tenantKey(t), lowercase(t.code), oneOf(t.status)],
)

export const contaminantCodePolicies = policies(contaminantCode, { audited: {} })

export const contaminantCodeFraction = wms.table(
  "contaminant_code_fraction",
  {
    ...id,
    ...tenant,
    ...timestamps,
    contaminantCodeId: uuid().notNull(),
    wasteFractionId: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.contaminantCodeId], contaminantCode),
    tenantReference(t, [t.wasteFractionId], wasteFraction),
    // One row per fraction a code applies to; the derived name would pass 63 bytes, so the key is named for what it holds.
    unique(tableObjectName(t.companyId.table, "membership_key", "contaminantCodeFraction")).on(t.companyId, t.contaminantCodeId, t.wasteFractionId),
    tenantIndex(t, t.wasteFractionId),
  ],
)

export const contaminantCodeFractionPolicies = policies(contaminantCodeFraction, { audited: { parent: contaminantCodeFraction.contaminantCodeId } })
