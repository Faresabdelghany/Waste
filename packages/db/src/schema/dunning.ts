// A project's payment reminder policy (#291 C17): one row per project and up
// to three steps under it. The policy names the product a reminder fee is
// invoiced as and the first due day it reminds; each step how many days past
// an invoice's due day it is sent, from which of the project's message
// templates, with which fee. A project without a row, or whose row has no
// steps, reminds nobody: off is the default (the coordinator's on #379).
//
// The legal cap is the domain's (@waste/domain/finance/dunning): the API
// judges a fee against the cap of the project's currency, and the database
// holds a step's fee to the highest cap of any currency, its position to the
// steps a policy may have and its days to the domain's bounds. The worker's
// sweep judges each fee again against the invoice's currency when it charges
// one, so a policy written before a cap fell never charges past it.
//
// Both are configuration, audited under `configure.finance`, the module the
// project's finance settings are written under; the reminders sent are the
// `invoice_reminder` ledger beside the invoices (finance.ts).
import { REMINDER_DAYS_OVERDUE, REMINDER_FEE_MAX_MINOR, REMINDER_STEPS_MAX } from "@waste/domain/finance/dunning"
import { sql } from "drizzle-orm"
import { check, date, integer, unique, uuid } from "drizzle-orm/pg-core"

import { tableObjectName } from "../names"
import { product } from "./catalogue"
import { id, projectScoped, timestamps } from "./columns"
import { messageTemplate } from "./messaging"
import { company, project } from "./organisation"
import { policies } from "./policies"
import { companyReference, projectKey, projectReference, tenantIndex, tenantReference, tenantUnique } from "./references"
import { wms } from "./wms"

export const dunningPolicy = wms.table(
  "dunning_policy",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    /** The first due day the policy reminds: an invoice due before it is never reminded, so switching the policy on does not remind the project's history. */
    appliesFrom: date().notNull(),
    /** The product a fee is invoiced as, its name and account; null where no step charges a fee. */
    feeProductId: uuid(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.feeProductId], product),
    projectKey(t),
    tenantUnique(t, t.projectId),
    tenantIndex(t, t.feeProductId),
  ],
)

export const dunningPolicyPolicies = policies(dunningPolicy, { audited: { parent: dunningPolicy.projectId } })

export const dunningStep = wms.table(
  "dunning_step",
  {
    ...id,
    ...projectScoped,
    ...timestamps,
    policyId: uuid().notNull(),
    /** The step's place in the sequence, from 1: the reminder after the one before. */
    position: integer().notNull(),
    /** Days past the invoice's due day it is sent. */
    daysOverdue: integer().notNull(),
    templateId: uuid().notNull(),
    /** The fee it charges, in the project's currency's minor units; 0 charges none. */
    feeMinor: integer().notNull(),
  },
  (t) => [
    companyReference(t, company),
    tenantReference(t, [t.projectId], project),
    projectReference(t, [t.policyId], dunningPolicy),
    projectReference(t, [t.templateId], messageTemplate),
    projectKey(t),
    unique(tableObjectName(t.companyId.table, "policy_position_key", "dunningStep")).on(t.companyId, t.policyId, t.position),
    check(tableObjectName(t.id.table, "position_range", "dunningStep"), sql`${t.position} between 1 and ${sql.raw(String(REMINDER_STEPS_MAX))}`),
    check(tableObjectName(t.id.table, "days_overdue_range", "dunningStep"), sql`${t.daysOverdue} between ${sql.raw(String(REMINDER_DAYS_OVERDUE.min))} and ${sql.raw(String(REMINDER_DAYS_OVERDUE.max))}`),
    // At most the highest legal cap of any currency; the project's own currency's cap is the API's to judge.
    check(tableObjectName(t.id.table, "fee_minor_range", "dunningStep"), sql`${t.feeMinor} between 0 and ${sql.raw(String(REMINDER_FEE_MAX_MINOR))}`),
    tenantIndex(t, t.templateId),
  ],
)

export const dunningStepPolicies = policies(dunningStep, { audited: { parent: dunningStep.policyId } })
