// The weight review (Issue #112): the office's judgement of an Unload's
// weight, one row per decision, through `unload_project_key`. A ledger: the
// latest decision is the Unload's review status
// (@waste/domain/finance/readings), and a correction names the new Unload row
// it wrote and never the reviewed one.
import { WEIGHT_REVIEW_DECISIONS } from "@waste/domain/finance/vocabulary"
import { sql } from "drizzle-orm"
import { check, index, text, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { userAccount } from "./access"
import { oneOf } from "./checks"
import { id, projectScoped, recorded } from "./columns"
import { unload } from "./execution"
import { company, project } from "./organisation"
import { companyReference, projectReference, tenantIndex, tenantReference } from "./references"
import { wms } from "./wms"

export const weightReview = wms.table(
  "weight_review",
  {
    ...id,
    ...projectScoped,
    ...recorded,
    unloadId: uuid().notNull(),
    decision: text({ enum: WEIGHT_REVIEW_DECISIONS }).notNull(),
    /** A rejection says why. */
    note: text(),
    /** On a correction: the new Unload row it wrote, never the reviewed one. */
    correctionUnloadId: uuid(),
    reviewedBy: uuid().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.unloadId], unload),
    projectReference(t, [t.correctionUnloadId], unload),
    tenantReference(t, [t.reviewedBy], userAccount),
    oneOf(t.decision),
    check(tableObjectName(t.id.table, "note_shape", "weightReview"), sql`${t.decision} <> 'rejected' or ${t.note} is not null`),
    check(tableObjectName(t.id.table, "correction_shape", "weightReview"), sql`(${t.decision} = 'corrected') = (${t.correctionUnloadId} is not null) and (${t.correctionUnloadId} is null or ${t.correctionUnloadId} <> ${t.unloadId})`),
    // The fold's one backward probe per unload, leading with the unload so it is the reference's index too.
    index(tableObjectName(t.companyId.table, "unload_id_idx", "weightReview")).on(t.companyId, t.unloadId, t.id),
    tenantIndex(t, t.correctionUnloadId),
    tenantIndex(t, t.reviewedBy),
    tenantIndex(t, t.projectId),
  ],
)
