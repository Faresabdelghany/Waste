// Leads and their activities (M9 of #293, @waste/domain/sales/quotations),
// under `customers.sales`: a prospect of one project, who they are as the
// Customer made from them would carry it, where they came from, and where the
// office's work on them stands. `GET`/`POST /leads` list and record them,
// `GET`/`PATCH /leads/:id` read and correct one, and three commands move it
// through LEAD_MOVES — `qualify`, `lose` with its reason, and `reopen` a lost
// one. Won is never a command: only a quotation's acceptance wins a lead
// (routes/quotations.ts), naming the Customer it made or the lead named
// already. `GET`/`POST /leads/:id/activities` read and append the activity
// ledger: a call, an e-mail, a meeting, a site visit or a note.
//
// The number is the company's running count (`L-4`), taken under the
// company's row lock as an application's. A lead may name a Customer the
// company has already, for a further sale; that customer's kind and id are
// what its quotations are priced with. No delete: a lead is lost.
import { Page } from "@waste/contracts/pagination"
import { Lead, LeadActivity, LeadActivityCreate, LeadActivityHistory, LeadCreate, LeadListQuery, LeadLose, LeadPatch } from "@waste/contracts/sales"
import type { Tx } from "@waste/db/client"
import { nextNumberOf } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { lead, leadActivity } from "@waste/db/schema/sales"
import { activityColumns, activityOf, leadColumns, leadOf, type LeadRow } from "@waste/db/shapes/sales"
import { OCCURRED_AT_SKEW_MS } from "@waste/domain/execution/commands"
import { leadLabel } from "@waste/domain/numbering"
import { leadMoveOf, leadMoveRefusal, type LeadCommand } from "@waste/domain/sales/quotations"
import { and, asc, eq } from "drizzle-orm"

import type { Principal } from "../auth/principal"
import { requireProject } from "../auth/projects"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { pageAt } from "../pagination"
import { describeProblem, invalidRequest, problem } from "../problem"
import { scoped } from "../scoped"
import { requireCustomer } from "./references"

const MODULE = "customers.sales"
const LeadPage = Page(Lead)

export const { get: getLead, locked: lockedLead, list: listLeads } = scoped(lead, { noun: "lead", reach: "projects", columns: leadColumns })

export const labelOfLead = (row: Pick<LeadRow, "number">): string => leadLabel(row.number)

/** A won lead is the customer's now: what it says of them is corrected on the customer. */
export const leadWon = (label: string) => `${label} is won; correct the customer it became instead`
export const OCCURRED_AHEAD = "An activity happened no later than now"

const lowercased = <T extends { email?: string | null }>(values: T): T => (values.email == null ? values : { ...values, email: values.email.toLowerCase() })

async function moved(tx: Tx, principal: Principal, id: string, command: Exclude<LeadCommand, "win">, lostReason: string | null): Promise<Lead> {
  const current = await lockedLead(tx, principal, id)
  const next = leadMoveOf(current.status, command)
  if (next === null) throw problem(409, { detail: leadMoveRefusal(labelOfLead(current), current.status, command) })
  const [row] = await tx
    .update(lead)
    .set({ status: next, lostReason })
    .where(and(eq(lead.companyId, principal.companyId), eq(lead.id, id)))
    .returning(leadColumns)
  return leadOf(row)
}

export function leadRoutes(deps: RouteDeps) {
  const { now } = deps
  const leadAnswers = (description: string) => ({
    200: describeJson(description, Lead),
    404: describeProblem("No lead with that id in the projects this account works in."),
    409: describeProblem("The lead stands where the command does not take it, in the domain's sentence."),
  })

  return routes(deps)
    .get(
      "/leads",
      {
        operationId: "listLeads",
        summary: "The leads",
        description: "One page of the Leads of the projects the caller works in, oldest first (ids are time-ordered). `projectId` narrows it to one of those projects, naming another is refused; `status`, `source` and `customerId` narrow it further. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: LeadListQuery,
        invalid: ["a filter is not of the vocabulary or not an id", "`projectId` is not a project this account works in"],
        responses: { 200: describeJson("One page of leads.", LeadPage) },
      },
      async (c) => {
        const { limit, cursor, projectId, status, source, customerId } = c.req.valid("query")
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        const { items, nextCursor } = await listLeads(
          c.get("tx"),
          principal,
          pageAt({ cursor, limit }),
          projectId === undefined ? undefined : eq(lead.projectId, projectId),
          status === undefined ? undefined : eq(lead.status, status),
          source === undefined ? undefined : eq(lead.source, source),
          customerId === undefined ? undefined : eq(lead.customerId, customerId),
        )
        return c.json({ items: items.map(leadOf), nextCursor })
      },
    )
    .post(
      "/leads",
      {
        operationId: "createLead",
        summary: "Record a lead",
        description:
          "Records a Lead `open` in a project the caller works in: who the prospect is — a person or an organisation, its name, and where it has them its registration number, e-mail (stored lowercase), phone and billing address — where it came from (`source`), and notes. `customerId` names a Customer the company has already, for a further sale (400 at the field for one it does not have); a quotation's acceptance makes the Customer otherwise. The server numbers it, the company's next, and mints the id.",
        module: MODULE,
        action: "create",
        body: LeadCreate,
        invalid: ["the body is missing a field, names a member the server owns (the number, the status, a loss's reason), a value outside the vocabulary, a project this account does not work in, or a customer the company does not have"],
        responses: { 201: describeCreated("The lead as it was recorded.", Lead) },
      },
      async (c) => {
        const body = lowercased(c.req.valid("json"))
        const tx = c.get("tx")
        const principal = c.get("principal")
        requireProject(principal, body.projectId)
        await requireCustomer(tx, principal.companyId, body.customerId)
        const number = await nextNumberOf(tx, lead, principal.companyId)
        const [row] = await tx
          .insert(lead)
          .values({ ...body, id: newId(), companyId: principal.companyId, number })
          .returning(leadColumns)
        return created(c, "/leads", leadOf(row))
      },
    )
    .get(
      "/leads/:id",
      {
        operationId: "getLead",
        summary: "One lead",
        description: "One Lead of the projects the caller works in. One of another project, or another company, is one that does not exist here.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The lead.", Lead),
          404: describeProblem("No lead with that id in the projects this account works in."),
        },
      },
      async (c) => c.json(leadOf(await getLead(c.get("tx"), c.get("principal"), c.req.valid("param").id))),
    )
    .patch(
      "/leads/:id",
      {
        operationId: "patchLead",
        summary: "Correct a lead",
        description:
          "Corrects a Lead that is not won — who the prospect is, where it came from, the Customer it names, the notes; at least one must be given. The project is its own. A won lead is refused (409): it is the Customer its acceptance made or named now, and what it says of them is corrected there.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: LeadPatch,
        invalid: ["the patch is empty, names a member the caller does not own, a value outside the vocabulary, or a customer the company does not have"],
        responses: leadAnswers("The lead as it now stands."),
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = lowercased(c.req.valid("json"))
        const tx = c.get("tx")
        const principal = c.get("principal")
        const current = await lockedLead(tx, principal, id)
        if (current.status === "won") throw problem(409, { detail: leadWon(labelOfLead(current)) })
        await requireCustomer(tx, principal.companyId, patch.customerId)
        const [row] = await tx
          .update(lead)
          .set(patch)
          .where(and(eq(lead.companyId, principal.companyId), eq(lead.id, id)))
          .returning(leadColumns)
        return c.json(leadOf(row))
      },
    )
    .post(
      "/leads/:id/qualify",
      {
        operationId: "qualifyLead",
        summary: "Qualify a lead",
        description: "Moves an `open` Lead to `qualified`: the office has judged it worth a quotation (409 from anywhere else). An open lead may be quoted too; qualifying is the office's own reading of the pipeline.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        responses: leadAnswers("The lead as it now stands."),
      },
      async (c) => c.json(await moved(c.get("tx"), c.get("principal"), c.req.valid("param").id, "qualify", null)),
    )
    .post(
      "/leads/:id/lose",
      {
        operationId: "loseLead",
        summary: "Lose a lead",
        description: "Moves an `open` or `qualified` Lead to `lost`, saying why (409 from anywhere else). Its quotations stand as they are; a lost lead is quoted no more until it is reopened.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: LeadLose,
        invalid: ["the reason is missing or empty"],
        responses: leadAnswers("The lead as it now stands."),
      },
      async (c) => c.json(await moved(c.get("tx"), c.get("principal"), c.req.valid("param").id, "lose", c.req.valid("json").reason)),
    )
    .post(
      "/leads/:id/reopen",
      {
        operationId: "reopenLead",
        summary: "Reopen a lost lead",
        description: "Moves a `lost` Lead back to `open`, its reason cleared: the prospect is back in play (409 from anywhere else).",
        module: MODULE,
        action: "edit",
        params: IdParam,
        responses: leadAnswers("The lead as it now stands."),
      },
      async (c) => c.json(await moved(c.get("tx"), c.get("principal"), c.req.valid("param").id, "reopen", null)),
    )
    .get(
      "/leads/:id/activities",
      {
        operationId: "listLeadActivities",
        summary: "A lead's activities",
        description: "Every activity recorded on one Lead of the projects the caller works in, in the order they were recorded.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The activities, oldest first.", LeadActivityHistory),
          404: describeProblem("No lead with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        await getLead(tx, principal, id)
        const rows = await tx
          .select(activityColumns)
          .from(leadActivity)
          .where(and(eq(leadActivity.companyId, principal.companyId), eq(leadActivity.leadId, id)))
          .orderBy(asc(leadActivity.id))
        return c.json({ items: rows.map(activityOf) })
      },
    )
    .post(
      "/leads/:id/activities",
      {
        operationId: "recordLeadActivity",
        summary: "Record an activity on a lead",
        description:
          "Appends an activity to one Lead, whatever its status — a call after a lead is lost is still worth recording: its kind, when it happened (`occurredAt`, now when absent, no later than now), and what was said or done. The caller is who recorded it. Answers 201 with the activity and no `Location`, like the ledger's appends.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: LeadActivityCreate,
        invalid: ["the body is missing its kind or summary, names a kind outside the vocabulary or a member the server owns, or an instant ahead of now"],
        responses: {
          201: describeJson("The activity as it was recorded.", LeadActivity),
          404: describeProblem("No lead with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        // A ledger row cannot be locked by the API's role: the lead is, so the activity is appended to a lead that stands.
        const parent = await lockedLead(tx, principal, id)
        const at = now()
        const occurredAt = body.occurredAt === undefined ? at : new Date(body.occurredAt)
        if (occurredAt.getTime() > at.getTime() + OCCURRED_AT_SKEW_MS) throw invalidRequest("body", [{ path: "occurredAt", message: OCCURRED_AHEAD }])
        const [row] = await tx
          .insert(leadActivity)
          .values({ id: newId(), companyId: principal.companyId, projectId: parent.projectId, leadId: id, kind: body.kind, occurredAt, summary: body.summary, recordedBy: principal.user.id, recordedAt: at })
          .returning(activityColumns)
        const answered: LeadActivity = activityOf(row)
        return c.json(answered, 201)
      },
    )
}
