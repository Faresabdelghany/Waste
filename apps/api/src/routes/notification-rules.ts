// A project's notification rules (O16 of #290, part b; C18 of #291): which
// customer notices the project sends and from which of its message templates —
// a Bulky Booking booked, cancelled, collected or not collected; the day-ahead
// collection reminder; a ticket's reply and completion; and the two
// broadcasts, a route cancelled or running late, each sent to the whole
// project or to the notification areas its rule names. `GET
// /projects/:id/notification-rules` reads them and `PUT` replaces them whole,
// under `configure.templates`, the module the templates are written under. A
// rule is the opt-in: a notice no rule names is never sent, and nothing has a
// default text (the coordinator's default on #351, pending the owner's
// review). The worker's customer notices consumer reads the rule when the
// event comes (apps/worker/src/notifications/customer-notices.ts) and queues the
// template to the booking's customer through `queueMessage`, whose send
// honours the customer's consent. The two billing notices (C16 of #291), an
// invoice issued and a credit note issued, are the opt-in to e-mailing a
// project's documents to their payers, which the worker's invoice delivery
// reads (apps/worker/src/finance/deliver-invoices.ts).
//
// Each template is one of the project's (400), of its notice's purpose (400,
// `noticePurpose`: a service notice is a service message, which the
// customer's consent governs, and a billing notice a billing one, owed
// whatever the customer chose), names no value its
// notice does not fill (400, `unfilledByNotice`) and is active (409,
// in `queueMessage`'s sentence) — judged at the write, and again at the send,
// where a template made inactive since refuses the notice. The set is written
// in place, as the Ticket SLA's is: a rule the body keeps keeps its id and
// moves only its template, one the body leaves out is deleted, under a
// transaction-scoped advisory lock on the set. The project is a path's row,
// its 404 the family's.
import { NotificationRules, NotificationRulesPut, type CustomerNoticeEvent, type NotificationRule } from "@waste/contracts/notifications"
import { planningArea } from "@waste/db/schema/planning-areas"
import { unfilledByNotice } from "@waste/domain/notifications/notices"
import { noticePurpose } from "@waste/domain/notifications/vocabulary"
import type { Tx } from "@waste/db/client"
import { templateInactive } from "@waste/db/commands/messaging"
import { messageTemplate } from "@waste/db/schema/messaging"
import { notificationRule, notificationRuleArea } from "@waste/db/schema/notifications"
import { CUSTOMER_NOTICE_EVENTS } from "@waste/domain/notifications/vocabulary"
import { ACTIVE_TEMPLATE_STATUSES } from "@waste/domain/messaging/vocabulary"
import { refuseUnless } from "@waste/domain/status-gates"
import { advisoryLock } from "@waste/db/commands/shared"
import { and, eq, inArray } from "drizzle-orm"
import { newId } from "@waste/db/ids"
import { requireOwnProject } from "../auth/projects"
import type { RouteDeps } from "../deps"
import { describeJson, IdParam, routes } from "../operation"
import { describeProblem, invalidRequest } from "../problem"

const MODULE = "configure.templates"

/** What a rule naming a template that is not the project's is told. */
export const PICK_A_PROJECT_TEMPLATE = "Pick a message template of this project"
/** What a rule naming a billing template is told. */
export const A_SERVICE_TEMPLATE = "A notice is a service message: pick a template for service"

/** What a billing notice naming a template of another purpose is told (C16 of #291). */
export const A_BILLING_TEMPLATE = "An invoice or a credit note is a billing message: pick a template for billing"
/** What a rule naming a template with a value its notice does not fill is told (C18 of #291). */
export const notFilledByNotice = (template: string, names: readonly string[]) =>
  `The template ${template} names ${names.map((name) => `{{${name}}}`).join(", ")}, which this notice does not fill`
/** What a broadcast naming an area that is not one of the project's notification areas is told. */
export const A_NOTIFICATION_AREA = "Pick a notification area of this project"

type Rules = NotificationRulesPut["rules"]

const columns = { id: notificationRule.id, event: notificationRule.event, templateId: notificationRule.templateId }
type Row = { id: string; event: string; templateId: string }
type AreaRow = { ruleId: string; planningAreaId: string }

const rulesOf = (projectId: string, rows: readonly Row[], areas: readonly AreaRow[]): NotificationRules => ({
  projectId,
  rules: [...rows]
    .sort((a, b) => CUSTOMER_NOTICE_EVENTS.indexOf(a.event as CustomerNoticeEvent) - CUSTOMER_NOTICE_EVENTS.indexOf(b.event as CustomerNoticeEvent))
    .map((row): NotificationRule => ({
      event: row.event as CustomerNoticeEvent,
      templateId: row.templateId,
      planningAreaIds: areas
        .filter((area) => area.ruleId === row.id)
        .map((area) => area.planningAreaId)
        .sort(),
    })),
})

async function areasIn(tx: Tx, companyId: string, projectId: string): Promise<AreaRow[]> {
  return await tx
    .select({ ruleId: notificationRuleArea.ruleId, planningAreaId: notificationRuleArea.planningAreaId })
    .from(notificationRuleArea)
    .where(and(eq(notificationRuleArea.companyId, companyId), eq(notificationRuleArea.projectId, projectId)))
}

async function requireAreas(tx: Tx, companyId: string, projectId: string, rules: Rules): Promise<void> {
  const ids = [...new Set(rules.flatMap((rule) => rule.planningAreaIds ?? []))]
  if (ids.length === 0) return
  const found = new Set(
    (
      await tx
        .select({ id: planningArea.id })
        .from(planningArea)
        .where(and(eq(planningArea.companyId, companyId), eq(planningArea.projectId, projectId), eq(planningArea.purpose, "notification"), inArray(planningArea.id, ids)))
    ).map((row) => row.id),
  )
  const issues = rules.flatMap((rule, index) => ((rule.planningAreaIds ?? []).some((id) => !found.has(id)) ? [{ path: `rules.${index}.planningAreaIds`, message: A_NOTIFICATION_AREA }] : []))
  if (issues.length > 0) throw invalidRequest("body", issues)
}

async function rulesIn(tx: Tx, companyId: string, projectId: string): Promise<Row[]> {
  return await tx
    .select(columns)
    .from(notificationRule)
    .where(and(eq(notificationRule.companyId, companyId), eq(notificationRule.projectId, projectId)))
}

async function requireTemplates(tx: Tx, companyId: string, projectId: string, rules: Rules): Promise<void> {
  const ids = [...new Set(rules.map((rule) => rule.templateId))]
  if (ids.length === 0) return
  const found = new Map(
    (
      await tx
        .select({ id: messageTemplate.id, name: messageTemplate.name, purpose: messageTemplate.purpose, status: messageTemplate.status, subject: messageTemplate.subject, body: messageTemplate.body })
        .from(messageTemplate)
        .where(and(eq(messageTemplate.companyId, companyId), eq(messageTemplate.projectId, projectId), inArray(messageTemplate.id, ids)))
    ).map((row) => [row.id, row]),
  )
  const issues = rules.flatMap((rule, index) => {
    const template = found.get(rule.templateId)
    if (template === undefined) return [{ path: `rules.${index}.templateId`, message: PICK_A_PROJECT_TEMPLATE }]
    const purpose = noticePurpose(rule.event)
    if (template.purpose !== purpose) return [{ path: `rules.${index}.templateId`, message: purpose === "billing" ? A_BILLING_TEMPLATE : A_SERVICE_TEMPLATE }]
    const unfilled = [...new Set([...unfilledByNotice(rule.event, template.subject ?? ""), ...unfilledByNotice(rule.event, template.body)])]
    if (unfilled.length > 0) return [{ path: `rules.${index}.templateId`, message: notFilledByNotice(template.name, unfilled) }]
    return []
  })
  if (issues.length > 0) throw invalidRequest("body", issues)
  for (const rule of rules) {
    const template = found.get(rule.templateId)
    if (template !== undefined) refuseUnless(template.status, ACTIVE_TEMPLATE_STATUSES, templateInactive(template.name))
  }
}

export function notificationRuleRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/projects/:id/notification-rules",
      {
        operationId: "getNotificationRules",
        summary: "A project's customer notices",
        description:
          "Which customer notices the project sends and from which of its message templates: a Bulky Booking booked, cancelled, collected (its stop completed) or not collected (its stop failed); the collection reminder the afternoon before a scheduled collection; a ticket's reply to the customer and its completion; a route cancelled or running late (not started at its planned start), to the customers it stops for, in the notification areas the rule names or the whole project when it names none; and the two billing notices, an invoice or a credit note issued, which e-mail the document to its payer (#291 C16). In the vocabulary's order. A notice no rule names is not sent; a project without rules answers an empty list and sends none.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The project's rules.", NotificationRules),
          404: describeProblem("No project with that id in the projects this account works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const principal = c.get("principal")
        requireOwnProject(principal, id)
        const tx = c.get("tx")
        return c.json(rulesOf(id, await rulesIn(tx, principal.companyId, id), await areasIn(tx, principal.companyId, id)))
      },
    )
    .put(
      "/projects/:id/notification-rules",
      {
        operationId: "putNotificationRules",
        summary: "Replace a project's customer notices",
        description: `Replaces the whole set with the one in the body: a notice the body leaves out is no longer sent, and an empty list sends none. Each notice is named once (400 at \`rules.N.event\`), from a template of the project (400 at \`rules.N.templateId\`, \`${PICK_A_PROJECT_TEMPLATE}\`) of the notice's purpose — service for a service notice (400, \`${A_SERVICE_TEMPLATE}\`), billing for \`invoice-issued\` and \`credit-note-issued\` (400, \`${A_BILLING_TEMPLATE}\`) — naming no value its notice does not fill (400) that is active (409). Only a broadcast (\`route-cancelled\`, \`route-late\`) names \`planningAreaIds\`, each one of the project's \`notification\` areas (400 at \`rules.N.planningAreaIds\`, \`${A_NOTIFICATION_AREA}\`); none is the whole project. A rule the body keeps keeps its id and moves only its template, so the audit log reads one row's history per notice. The notices are sent from the next event on, through the deployment's messaging provider — a log-only sender until a provider is chosen — a service notice only to a customer who allows service messages, a billing notice to every payer.`,
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: NotificationRulesPut,
        invalid: ["the body is missing `rules`, names a member it does not own, names a notice twice, names a template that is not the project's, not of its notice's purpose or with a value its notice does not fill, or names an area that is not one of the project's notification areas"],
        responses: {
          200: describeJson("The project's rules as they now stand.", NotificationRules),
          404: describeProblem("No project with that id in the projects this account works in."),
          409: describeProblem("A template named is inactive."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { rules } = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        requireOwnProject(principal, id)
        await requireTemplates(tx, principal.companyId, id, rules)
        await requireAreas(tx, principal.companyId, id, rules)
        await advisoryLock(tx, `notification-rules:${principal.companyId}:${id}`)
        const current = new Map((await rulesIn(tx, principal.companyId, id)).map((row) => [row.event, row]))
        const kept = new Set<string>(rules.map((rule) => rule.event))
        const gone = [...current.values()].filter((row) => !kept.has(row.event)).map((row) => row.id)
        if (gone.length > 0) {
          await tx.delete(notificationRuleArea).where(and(eq(notificationRuleArea.companyId, principal.companyId), inArray(notificationRuleArea.ruleId, gone)))
          await tx.delete(notificationRule).where(and(eq(notificationRule.companyId, principal.companyId), inArray(notificationRule.id, gone)))
        }
        const rows: Row[] = []
        const fresh = rules.filter((rule) => !current.has(rule.event))
        if (fresh.length > 0) {
          rows.push(...(await tx.insert(notificationRule).values(fresh.map((rule) => ({ id: newId(), companyId: principal.companyId, projectId: id, event: rule.event, templateId: rule.templateId }))).returning(columns)))
        }
        for (const rule of rules) {
          const before = current.get(rule.event)
          if (before === undefined) continue
          if (before.templateId === rule.templateId) {
            rows.push(before)
            continue
          }
          const [row] = await tx
            .update(notificationRule)
            .set({ templateId: rule.templateId })
            .where(and(eq(notificationRule.companyId, principal.companyId), eq(notificationRule.id, before.id)))
            .returning(columns)
          rows.push(row)
        }
        const byEvent = new Map(rows.map((row) => [row.event, row.id]))
        const held = await areasIn(tx, principal.companyId, id)
        const wanted = rules.flatMap((rule) => (rule.planningAreaIds ?? []).map((planningAreaId) => ({ ruleId: byEvent.get(rule.event) as string, planningAreaId })))
        const key = (area: AreaRow) => `${area.ruleId}:${area.planningAreaId}`
        const wantedKeys = new Set(wanted.map(key))
        const heldKeys = new Set(held.map(key))
        for (const area of held.filter((row) => !wantedKeys.has(key(row)))) {
          await tx.delete(notificationRuleArea).where(and(eq(notificationRuleArea.companyId, principal.companyId), eq(notificationRuleArea.ruleId, area.ruleId), eq(notificationRuleArea.planningAreaId, area.planningAreaId)))
        }
        const added = wanted.filter((area) => !heldKeys.has(key(area)))
        if (added.length > 0) await tx.insert(notificationRuleArea).values(added.map((area) => ({ id: newId(), companyId: principal.companyId, projectId: id, ...area })))
        return c.json(rulesOf(id, rows, await areasIn(tx, principal.companyId, id)))
      },
    )
}
