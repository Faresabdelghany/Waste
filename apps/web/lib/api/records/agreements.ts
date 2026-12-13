// Agreements and subscriptions on the prototype's records (Issue #183, slice
// 9a of #81): the Registry's effective-dated pair (`@waste/contracts/
// agreements`, imported as types so no zod reaches the bundle; the routes
// are apps/api/src/routes/agreements.ts) as the two kinds of one module,
// `customers.agreements` — the agreements listed first, then every
// agreement's subscriptions, which name their agreement through the rows
// loaded just before them. Which adapter owns a record is lib/data/
// agreements.ts's one rule: the id's prefix, then the kind the form stamped.
//
// An agreement names its customer and its payer through the switched
// contacts module — by web id on the record, resolved to the server's id on
// a write, refused when the store holds no such row — and its project
// through the organisation. Its status is the wire's three (`draft`,
// `active`, `cancelled`), listed as the adapter's `statuses`, so the store
// spells a move to Cancelled and refuses the lifecycle's Pending, Expiring,
// Expired and Terminated before the API sees them: those are readings of the
// period (ADR-0005), and the end of an agreement is its `validTo`, never a
// delete. The transitions a row offers follow its wire status. Its price list
// is a list of `commercial.price-rows`, read before this module (#291): the
// list's web id on the record, `PROJECT_DEFAULT_LIST` for the wire's null.
//
// A subscription names its product and its place — a property or a shared
// collection point, one of the two — by the rows of their switched modules
// (slices 10 and 9b), read before this one: the web id on the record, the
// name beside it for the edit form to show, and on a write the store's
// resolver first, then a chip's or a bare id (`referencedId`) for a row the
// store does not hold. No status is on the wire, so every move is refused;
// the record's status is a reading of its period on the project's day
// (Pending, Active, Expired), the same day the planning areas are read on.
//
// #79's gates are the API's: an inactive customer or payer on an agreement,
// a draft product or an unserved place on a subscription come back as the
// API's 409 sentence through the store's toast. The one refusal spelled here
// beyond the form's own fields: the agreement form's "Initial subscription"
// names a product the API takes only as a row of its own, so a create that
// fills it is refused at the field and the subscription is added once the
// agreement is saved.
//
// Periods are spelled two ways: the wire's `validTo` is the first day out of
// force, the form's "Effective to" and "Valid to" the last day in, as every
// fixture end date reads and as the planning adapter has it; a day is added
// on the way out and taken on the way in.
//
// Ids. Every agreement is `agreement-<uuid>` and every subscription
// `subscription-<uuid>` from the start: no fixture lends its id, since the
// tickets that named agreements by the fixtures' ids read the API's now
// (#182, the plan on #81, fixture ids (b)).
import type {
  Agreement,
  AgreementStatus,
  AgreementTerminated,
  AgreementTermination,
  Subscription,
  SubscriptionChange,
  SubscriptionPause,
  SubscriptionPauseCreate,
  SubscriptionPaused,
  SubscriptionPausePatch,
} from "@waste/contracts/agreements"
import type { SubscriptionMove, SubscriptionMoved } from "@waste/contracts/containers"
import { ONE_PLACE } from "@waste/domain/registry/agreements"
import { AGREEMENT_LIFECYCLE } from "@waste/domain/registry/lifecycles"
import { AGREEMENT_STATUSES as WIRE_AGREEMENT_STATUSES, BILLING_CADENCES } from "@waste/domain/registry/vocabulary"

import { AGREEMENT_PREFIX, AGREEMENT_RECORD_KIND, AGREEMENTS_MODULE, isAgreementRecord, isSubscriptionRecord, PRICE_LIST_PREFIX, PRODUCT_PREFIX, PROJECT_DEFAULT_LIST, PROPERTY_PREFIX, referencedId, SHARED_POINT_PREFIX, SUBSCRIPTION_PREFIX, SUBSCRIPTION_RECORD_KIND } from "@/lib/data/agreements"
import { formLabels } from "@/lib/data/business-form-records"
import { A_CURRENCY, currencyRefusal } from "@/lib/data/field-formats"
import { type BusinessRecord } from "@/lib/data/business-modules"
import { CHANGE_SERVICE_FORM, MOVE_CONTAINERS_FORM, PAUSE_FORM, TERMINATE_FORM } from "@/lib/data/subscription-lifecycle"
import { firstDayOut, lastDayIn, periodOn, type PeriodStanding } from "@waste/domain/periods"

import { command, create, listAll, patch, post } from "../client"
import { patchOf, type Client, type CommandInput, type MappingContext, type RecordAction, type ResourceAdapter, type ServerModule, transitionLabels } from "./adapter"
import { isLocalRefusal, statusLabel, statusToken, typed, webIdOf, type LocalRefusal } from "@/lib/records/fields"
import { todayIn } from "./clock"
import type { ActionOutcome, SendAction } from "./server-records"
import { windowFact, windowOf, windowValues, type WindowKeys } from "./time-windows"

const refusal = (path: string, message: string): LocalRefusal => ({ path, message })

/** The form's service window (O14 of #290). */
const SERVICE_WINDOW_KEYS: WindowKeys = { from: "serviceWindowStart", to: "serviceWindowEnd" }

/** The wire's agreement statuses, the vocabulary's own tuple: exactly what a patch may say. */
export const AGREEMENT_STATUSES: readonly AgreementStatus[] = WIRE_AGREEMENT_STATUSES

/** The transitions an agreement offers, by its wire status, as the domain's lifecycle says (#726): a cancelled agreement offers none. */
const TRANSITIONS: Readonly<Record<AgreementStatus, readonly string[]>> = transitionLabels(AGREEMENT_LIFECYCLE)

/** What the agreement form's "Initial subscription" is refused with: the API takes a subscription as a row of its own, under a saved agreement. */
export const INITIAL_SUBSCRIPTION_REFUSAL = "Save the agreement first, then add its subscription from the agreement's actions"

export const QUANTITY_REFUSAL = "A quantity is a whole number, 1 or more"

/** `2026-01-01 – 2026-12-31`, or `– open` while it runs: the period as the form's last day in force. */
const periodLabel = (validFrom: string, validTo: string | null) => `${validFrom} – ${validTo === null ? "open" : lastDayIn(validTo)}`

function countOf(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : Number.NaN
}

const wireStatusOf = (record: Pick<BusinessRecord, "status">): AgreementStatus | undefined => AGREEMENT_STATUSES.find((candidate) => candidate === statusToken(record.status))

/** A row of another module the store may or may not hold: its web id and the name a person reads, the server's id as a chip when it holds none. */
function referenced(context: MappingContext, serverId: string, prefix: string): { id: string; name: string } {
  const record = context.resolve.byServerId(serverId)
  if (record !== undefined) return { id: record.id, name: record.name }
  const chip = webIdOf(prefix, serverId)
  return { id: chip, name: chip }
}

/** The server id a chip or a web id stands for: the store's row first, then the chip's own id, so a switched module resolves and an unswitched one is named by id. */
const chipServerId = (value: string | undefined, prefix: string, context: MappingContext): string | undefined =>
  (value === undefined ? undefined : context.resolve.serverIdOf(value)) ?? referencedId(value, prefix)

// The lifecycle (#291, slice 10): a change of service, a pause, a termination

/** The actions, by name: each answers another resource than the row, so the surface re-reads what it changed (`refreshModule`). */
export const CHANGE_SERVICE = "change-service"
export const PAUSE = "pause"
export const MOVE_PAUSE = "move-pause"
export const CANCEL_PAUSE = "cancel-pause"
export const TERMINATE = "terminate"
export const MOVE_CONTAINERS = "move-containers"

/** What a change naming neither a product nor a quantity is refused with, before the API sees it. */
export const CHANGE_NAMES_NOTHING = "Pick the product or the quantity the new service takes"

const dayOf = (value: unknown): string | undefined => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined)
const textOf = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined)

/** The change: its first day is the wire's `on`, the product the products module's row, a blank field the subscription's own. */
const changeServiceAction: RecordAction<Subscription> = {
  toBody: (input, _record, context) => {
    const on = dayOf(input.from)
    if (on === undefined) return refusal("from", "Pick the first day of the new service")
    const picked = textOf(input.productId)
    const productId = picked === undefined ? undefined : chipServerId(picked, PRODUCT_PREFIX, context)
    if (picked !== undefined && productId === undefined) return refusal("productId", "Pick a product the API holds")
    const quantity = countOf(textOf(input.quantity))
    if (Number.isNaN(quantity)) return refusal("quantity", QUANTITY_REFUSAL)
    if (productId === undefined && quantity === undefined) return refusal("productId", CHANGE_NAMES_NOTHING)
    return { on, ...(productId === undefined ? {} : { productId }), ...(quantity === undefined ? {} : { quantity }) } satisfies SubscriptionChange
  },
  run: (client, serverId, body) => create<Subscription>(client, `/subscriptions/${serverId}/change`, body).then((created) => created.body),
  refused: (record) => `${record.name}'s service was not changed`,
  labels: formLabels(CHANGE_SERVICE_FORM([]), { on: "from" }),
}

/** Told where a pause would outlast the subscription it pauses, whose last day in is `lastDay`. */
export const pauseOutlasts = (lastDay: string) => `The subscription's last day is ${lastDay}: the pause ends on or before it`

/** The pause: its first day as the wire's, its last day in as the form spells every end, blank for a pause until it is resumed. */
const pauseAction: RecordAction<SubscriptionPaused> = {
  toBody: (input, record) => {
    const validFrom = dayOf(input.from)
    if (validFrom === undefined) return refusal("from", "Pick the first day paused")
    const last = textOf(input.lastDay)
    const lastDay = last === undefined ? undefined : dayOf(last)
    if (last !== undefined && lastDay === undefined) return refusal("lastDay", "Pick the last day paused, or leave it blank")
    // The API holds a pause inside its subscription's period, and refuses one that outlasts it by the wire's validTo.
    const subscriptionLastDay = typed(record, "validTo")
    if (subscriptionLastDay !== undefined && validFrom > subscriptionLastDay) return refusal("from", pauseOutlasts(subscriptionLastDay))
    if (subscriptionLastDay !== undefined && (lastDay === undefined || lastDay > subscriptionLastDay)) return refusal("lastDay", pauseOutlasts(subscriptionLastDay))
    return { validFrom, ...(lastDay === undefined ? {} : { validTo: firstDayOut(lastDay) }) } satisfies SubscriptionPauseCreate
  },
  run: (client, serverId, body) => create<SubscriptionPaused>(client, `/subscriptions/${serverId}/pauses`, body).then((created) => created.body),
  refused: (record) => `${record.name} was not paused`,
  labels: formLabels(PAUSE_FORM, { validFrom: "from", validTo: "lastDay" }),
}

/** A pause is not a record of the module: an action of its subscription names it by the server's id, as the subscription's pause list read it. */
type PauseWrite = { pauseId: string; values: SubscriptionPausePatch }

/** A pause's end moved — to today, to resume it now: `resumeOn` is the day collections resume, the wire's `validTo`. */
const movePauseAction: RecordAction<SubscriptionPaused, PauseWrite> = {
  toBody: (input) => {
    const pauseId = textOf(input.pauseId)
    if (pauseId === undefined) return refusal("pauseId", "Pick a pause")
    const resumeOn = dayOf(input.resumeOn)
    if (resumeOn === undefined) return refusal("resumeOn", "Pick the day collections resume")
    return { pauseId, values: { validTo: resumeOn } } satisfies PauseWrite
  },
  run: (client, _serverId, write) => patch<SubscriptionPaused>(client, `/subscription-pauses/${write.pauseId}`, write.values),
  refused: (record) => `${record.name}'s pause was not moved`,
}

/** A pause that has not begun, cancelled. */
const cancelPauseAction: RecordAction<SubscriptionPause, { pauseId: string }> = {
  toBody: (input) => {
    const pauseId = textOf(input.pauseId)
    return pauseId === undefined ? refusal("pauseId", "Pick a pause") : { pauseId }
  },
  run: (client, _serverId, body) => command<SubscriptionPause>(client, `/subscription-pauses/${body.pauseId}/cancel`, {}),
  refused: (record) => `${record.name}'s pause was not cancelled`,
}

/** The termination: the agreement's last day in, as the form spells every end; the wire's `on` is the day after. */
const terminateAction: RecordAction<AgreementTerminated> = {
  toBody: (input) => {
    const lastDay = dayOf(input.lastDay)
    if (lastDay === undefined) return refusal("lastDay", "Pick the agreement's last day")
    return { on: firstDayOut(lastDay) } satisfies AgreementTermination
  },
  run: (client, serverId, body) => post<AgreementTerminated>(client, `/agreements/${serverId}/terminate`, body).then((answer) => answer.body),
  refused: (record) => `${record.name} was not terminated`,
  labels: formLabels(TERMINATE_FORM, { on: "lastDay" }),
}

/** A bulk move (#771) from a subscription or an agreement, by its path: the first day under the new subscription, and that subscription's server id. */
const moveContainersAction = (family: "subscriptions" | "agreements"): RecordAction<SubscriptionMoved> => ({
  toBody: (input, _record, context) => {
    const on = dayOf(input.from)
    if (on === undefined) return refusal("from", "Pick the first day under the new subscription")
    const subscriptionId = chipServerId(textOf(input.toSubscriptionId), SUBSCRIPTION_PREFIX, context)
    if (subscriptionId === undefined) return refusal("toSubscriptionId", "Pick a subscription the API holds")
    return { subscriptionId, on } satisfies SubscriptionMove
  },
  run: (client, serverId, body) => post<SubscriptionMoved>(client, `/${family}/${serverId}/move-containers`, body).then((answer) => answer.body),
  refused: (record) => `${record.name}'s containers were not moved`,
  labels: formLabels(MOVE_CONTAINERS_FORM("Subscription"), { on: "from", subscriptionId: "toSubscriptionId" }),
})

/** One of the lifecycle's actions through the store's `sendAction`, its answer typed: the one way a surface asks for one. */
const lifecycle = <Answer>(sendAction: SendAction, recordId: string, name: string, input: CommandInput): Promise<ActionOutcome<Answer>> =>
  sendAction(AGREEMENTS_MODULE.workspaceId, AGREEMENTS_MODULE.moduleId, recordId, name, input) as Promise<ActionOutcome<Answer>>

/** A subscription's change of service; the answer is the subscription replacing it. */
export const changeService = (sendAction: SendAction, recordId: string, input: CommandInput) => lifecycle<Subscription>(sendAction, recordId, CHANGE_SERVICE, input)
/** A subscription's pause; the answer carries the stops left to remove by hand. */
export const pauseSubscription = (sendAction: SendAction, recordId: string, input: CommandInput) => lifecycle<SubscriptionPaused>(sendAction, recordId, PAUSE, input)
/** A pause of the subscription resumed on a day, today's to resume it now. */
export const resumePause = (sendAction: SendAction, recordId: string, pauseId: string, resumeOn: string) => lifecycle<SubscriptionPaused>(sendAction, recordId, MOVE_PAUSE, { pauseId, resumeOn })
/** A pause of the subscription that has not begun, cancelled. */
export const cancelPause = (sendAction: SendAction, recordId: string, pauseId: string) => lifecycle<SubscriptionPause>(sendAction, recordId, CANCEL_PAUSE, { pauseId })
/** An agreement's termination; the answer carries the stops left to remove by hand. */
export const terminateAgreement = (sendAction: SendAction, recordId: string, input: CommandInput) => lifecycle<AgreementTerminated>(sendAction, recordId, TERMINATE, input)

/** Every container of a subscription or an agreement moved to another subscription (#771); the answer is their new placements. */
export const moveContainers = (sendAction: SendAction, recordId: string, input: CommandInput) => lifecycle<SubscriptionMoved>(sendAction, recordId, MOVE_CONTAINERS, input)

/** A subscription's pauses, oldest first: what its details list, with what each offers. */
export const subscriptionPauses = (client: Client, serverId: string): Promise<SubscriptionPause[]> => listAll<SubscriptionPause>(client, "/subscription-pauses", { subscriptionId: serverId })

/** The customer a party field names, as the server's id: the store's row, else the chip an unresolved row was shown as. */
const partyServerId = (record: BusinessRecord, key: string, context: MappingContext) => chipServerId(typed(record, key), "customer", context)

/** What a price list the store does not hold is refused with. */
export const PRICE_LIST_REFUSAL = "Pick a price list the API holds"

/** The price list the record names, as the server's id: null for the project's default list — blank, or the default picked — undefined for a list the store does not hold. */
function priceListServerId(record: BusinessRecord, context: MappingContext): string | null | undefined {
  const picked = typed(record, "priceListId")
  if (picked === undefined || picked === PROJECT_DEFAULT_LIST) return null
  return chipServerId(picked, PRICE_LIST_PREFIX, context)
}

/** What the record says the agreement's fields are, as the wire spells them: undefined leaves a field alone on a patch, null clears it. */
function agreementFields(record: BusinessRecord, context: MappingContext) {
  const lastDay = typed(record, "effectiveTo")
  return {
    number: typed(record, "agreementNumber"),
    customerId: partyServerId(record, "customerId", context),
    payerCustomerId: partyServerId(record, "payerId", context),
    status: wireStatusOf(record),
    billingCadence: typed(record, "billingCadence"),
    currency: typed(record, "currency"),
    // The record carries notes only where the wire has some, so a blank and an absent field both read as the wire's null.
    notes: typed(record, "internalNotes") ?? null,
    priceListId: priceListServerId(record, context),
    serviceWindow: windowOf(record, SERVICE_WINDOW_KEYS),
    validFrom: typed(record, "effectiveFrom"),
    validTo: lastDay === undefined ? null : firstDayOut(lastDay),
  }
}

export const agreementAdapter: ResourceAdapter<Agreement> = {
  prefix: AGREEMENT_PREFIX,
  auditTable: "agreement",
  owns: isAgreementRecord,
  statuses: AGREEMENT_STATUSES,
  lifecycle: AGREEMENT_LIFECYCLE,
  list: (client) => listAll<Agreement>(client, "/agreements"),
  toRecord: (agreement, context) => {
    const customer = referenced(context, agreement.customerId, "customer")
    const payer = referenced(context, agreement.payerCustomerId, "customer")
    const samePayer = agreement.payerCustomerId === agreement.customerId
    const project = context.resolve.byServerId(agreement.projectId)
    const projectWebId = project?.id ?? webIdOf("project", agreement.projectId)
    const period = periodLabel(agreement.validFrom, agreement.validTo)
    const lastDay = agreement.validTo === null ? undefined : lastDayIn(agreement.validTo)
    const priceList = agreement.priceListId === null ? undefined : referenced(context, agreement.priceListId, PRICE_LIST_PREFIX)
    return {
      name: `${agreement.number} · ${customer.name}`,
      context: `${customer.name} · ${samePayer ? "same payer" : `payer ${payer.name}`}`,
      status: statusLabel(agreement.status),
      value: period,
      description: `Agreement of ${customer.name}${samePayer ? "" : `, billed to ${payer.name}`}.`,
      facts: {
        Kind: AGREEMENT_RECORD_KIND,
        Number: agreement.number,
        Customer: customer.name,
        Payer: payer.name,
        Project: project?.name ?? "Project",
        Billing: statusLabel(agreement.billingCadence),
        Currency: agreement.currency,
        ...(priceList === undefined ? {} : { "Price list": priceList.name }),
        ...(agreement.notes === null ? {} : { Notes: agreement.notes }),
        ...(agreement.serviceWindow === null ? {} : { "Service window": windowFact(agreement.serviceWindow) }),
        "Valid from": agreement.validFrom,
        ...(lastDay === undefined ? {} : { "Valid to": lastDay }),
      },
      related: samePayer ? [customer.name] : [customer.name, payer.name],
      allowedTransitions: [...TRANSITIONS[agreement.status]],
      projectIds: [projectWebId],
      recordKind: AGREEMENT_RECORD_KIND,
      submittedValues: {
        projectId: projectWebId,
        agreementNumber: agreement.number,
        customerId: customer.id,
        payerId: payer.id,
        effectiveFrom: agreement.validFrom,
        ...(lastDay === undefined ? {} : { effectiveTo: lastDay }),
        billingCadence: agreement.billingCadence,
        currency: agreement.currency,
        ...(agreement.notes === null ? {} : { internalNotes: agreement.notes }),
        priceListId: priceList?.id ?? PROJECT_DEFAULT_LIST,
        ...windowValues(agreement.serviceWindow, SERVICE_WINDOW_KEYS),
      },
    }
  },
  toCreateBody: (record, context) => {
    const projectWebId = typed(record, "projectId") ?? record.projectIds?.[0]
    const projectId = projectWebId === undefined ? undefined : context.resolve.serverIdOf(projectWebId)
    if (projectId === undefined) return refusal("projectId", "Pick a project")
    const fields = agreementFields(record, context)
    if (fields.number === undefined) return refusal("agreementNumber", "An agreement needs a number")
    if (fields.customerId === undefined) return refusal("customerId", "Pick a customer the API holds")
    if (fields.payerCustomerId === undefined) return refusal("payerId", "Pick a payer the API holds")
    if (typed(record, "productId") !== undefined) return refusal("productId", INITIAL_SUBSCRIPTION_REFUSAL)
    if (fields.validFrom === undefined) return refusal("effectiveFrom", "An agreement needs the first day it is in force")
    if (fields.billingCadence === undefined || !(BILLING_CADENCES as readonly string[]).includes(fields.billingCadence)) return refusal("billingCadence", "Pick a billing cadence")
    if (fields.currency === undefined) return refusal("currency", "An agreement needs a currency")
    if (currencyRefusal(fields.currency) !== undefined) return refusal("currency", A_CURRENCY)
    if (fields.priceListId === undefined) return refusal("priceListId", PRICE_LIST_REFUSAL)
    if (isLocalRefusal(fields.serviceWindow)) return fields.serviceWindow
    return {
      projectId,
      number: fields.number,
      customerId: fields.customerId,
      payerCustomerId: fields.payerCustomerId,
      // A create says a status only where the form set one other than the API's default.
      ...(fields.status === undefined || fields.status === "draft" ? {} : { status: fields.status }),
      billingCadence: fields.billingCadence,
      currency: fields.currency,
      ...(fields.notes === null ? {} : { notes: fields.notes }),
      // Absent is the project's default list.
      ...(fields.priceListId === null ? {} : { priceListId: fields.priceListId }),
      ...(fields.serviceWindow === null ? {} : { serviceWindow: fields.serviceWindow }),
      validFrom: fields.validFrom,
      ...(fields.validTo === null ? {} : { validTo: fields.validTo }),
    }
  },
  toPatchBody: (before, after, context) => {
    if ((typed(after, "projectId") ?? after.projectIds?.[0]) !== (typed(before, "projectId") ?? before.projectIds?.[0])) return refusal("projectId", "An agreement stays in its project")
    if (typed(after, "productId") !== typed(before, "productId")) return refusal("productId", INITIAL_SUBSCRIPTION_REFUSAL)
    const fields = agreementFields(after, context)
    if (typed(after, "customerId") !== undefined && fields.customerId === undefined) return refusal("customerId", "Pick a customer the API holds")
    if (typed(after, "payerId") !== undefined && fields.payerCustomerId === undefined) return refusal("payerId", "Pick a payer the API holds")
    if (fields.currency !== undefined && currencyRefusal(fields.currency) !== undefined) return refusal("currency", A_CURRENCY)
    if (fields.priceListId === undefined) return refusal("priceListId", PRICE_LIST_REFUSAL)
    if (isLocalRefusal(fields.serviceWindow)) return fields.serviceWindow
    return patchOf(before, after, (record) => {
      const read = agreementFields(record, context)
      return { ...read, serviceWindow: isLocalRefusal(read.serviceWindow) ? undefined : read.serviceWindow }
    })
  },
  create: (client, body) => create<Agreement>(client, "/agreements", body).then((created) => created.body),
  update: (client, serverId, body) => patch<Agreement>(client, `/agreements/${serverId}`, body),
  actions: { [TERMINATE]: terminateAction, [MOVE_CONTAINERS]: moveContainersAction("agreements") },
}

/** What a subscription's create carries: the agreement it is posted under, and the body the contract accepts. */
type SubscriptionWrite = { agreementId: string; body: unknown }

/** The subscription's status as a reading of its period on the project's day. */
const SUBSCRIPTION_STATUS: Record<PeriodStanding, "Pending" | "Active" | "Expired"> = { upcoming: "Pending", "in-force": "Active", ended: "Expired" }

export const subscriptionAdapter: ResourceAdapter<Subscription, SubscriptionWrite> = {
  prefix: SUBSCRIPTION_PREFIX,
  auditTable: "subscription",
  owns: isSubscriptionRecord,
  // No status on the wire: the record's is a reading of its period, and every move the lifecycle offers is refused.
  statuses: undefined,
  // The flat list across agreements (`GET /subscriptions`, added for this
  // slice as placements are listed across containers): one read for the
  // module, where one per agreement was a burst of fifty on the seeded tenant.
  list: (client) => listAll<Subscription>(client, "/subscriptions"),
  toRecord: (subscription, context) => {
    // The agreement's row, loaded just before this one in the module's order; the agreement's own id names it when the rows are not there.
    const agreement = context.resolve.byServerId(subscription.agreementId)
    const agreementWebId = agreement?.id ?? webIdOf(AGREEMENT_PREFIX, subscription.agreementId)
    const number = agreement === undefined ? agreementWebId : (typed(agreement, "agreementNumber") ?? agreement.name)
    const product = referenced(context, subscription.productId, PRODUCT_PREFIX)
    const property = subscription.propertyId === null ? undefined : referenced(context, subscription.propertyId, PROPERTY_PREFIX)
    const point = subscription.sharedCollectionPointId === null ? undefined : referenced(context, subscription.sharedCollectionPointId, SHARED_POINT_PREFIX)
    const place = property ?? point
    const project = context.resolve.byServerId(subscription.projectId)
    const projectWebId = project?.id ?? webIdOf("project", subscription.projectId)
    const day = todayIn(context, project === undefined ? undefined : typed(project, "timezone"))
    const lastDay = subscription.validTo === null ? undefined : lastDayIn(subscription.validTo)
    return {
      name: `${number} · ${product.name}`,
      context: agreement?.context ?? number,
      status: SUBSCRIPTION_STATUS[periodOn(subscription, day)],
      value: periodLabel(subscription.validFrom, subscription.validTo),
      description: `One product delivered at one place under ${number}.`,
      facts: {
        Kind: SUBSCRIPTION_RECORD_KIND,
        Agreement: number,
        Product: product.name,
        ...(property === undefined ? {} : { Property: property.name }),
        ...(point === undefined ? {} : { "Shared collection point": point.name }),
        Quantity: String(subscription.quantity),
        "Valid from": subscription.validFrom,
        ...(lastDay === undefined ? {} : { "Valid to": lastDay }),
      },
      related: [agreement?.name ?? agreementWebId, product.name, ...(place === undefined ? [] : [place.name])],
      projectIds: [projectWebId],
      recordKind: SUBSCRIPTION_RECORD_KIND,
      submittedValues: {
        agreementId: agreementWebId,
        projectId: projectWebId,
        productId: product.id,
        // The names the edit form shows the product and the place by, since it picks neither (lib/data/agreements.ts).
        productName: product.name,
        // Which of the form's two place pickers holds the place (lib/data/agreements.ts): the edit shows that one.
        placeKind: point === undefined ? "property" : "shared-point",
        ...(property === undefined ? {} : { propertyId: property.id, propertyName: property.name }),
        ...(point === undefined ? {} : { sharedPointId: point.id, sharedPointName: point.name }),
        quantity: String(subscription.quantity),
        validFrom: subscription.validFrom,
        ...(lastDay === undefined ? {} : { validTo: lastDay }),
      },
    }
  },
  toCreateBody: (record, context) => {
    // The agreement is a switched module's row: the store's resolver alone names it, never a typed id.
    const agreementWebId = typed(record, "agreementId")
    const agreementId = agreementWebId === undefined ? undefined : context.resolve.serverIdOf(agreementWebId)
    if (agreementId === undefined) {
      // A row the workspace minted this session (`<moduleId>-<kind>-<clock>`, business-workspace.tsx) whose create has not answered yet holds no server id: the wait is the remedy, as the store's commands say.
      if (agreementWebId?.startsWith(`${AGREEMENTS_MODULE.moduleId}-`)) return refusal("agreementId", "The agreement is not on the API yet: wait for it to be saved, then try again")
      return refusal("agreementId", "Pick an agreement the API holds")
    }
    const productId = chipServerId(typed(record, "productId"), PRODUCT_PREFIX, context)
    if (productId === undefined) return refusal("productId", "Pick a product the API holds")
    const propertyText = typed(record, "propertyId")
    const pointText = typed(record, "sharedPointId")
    if ((propertyText === undefined) === (pointText === undefined)) return refusal("propertyId", ONE_PLACE)
    const propertyId = chipServerId(propertyText, PROPERTY_PREFIX, context)
    if (propertyText !== undefined && propertyId === undefined) return refusal("propertyId", "Pick a property the API holds")
    const sharedCollectionPointId = chipServerId(pointText, SHARED_POINT_PREFIX, context)
    if (pointText !== undefined && sharedCollectionPointId === undefined) return refusal("sharedPointId", "Pick a shared collection point the API holds")
    const quantity = countOf(typed(record, "quantity"))
    if (Number.isNaN(quantity)) return refusal("quantity", QUANTITY_REFUSAL)
    const validFrom = typed(record, "validFrom")
    if (validFrom === undefined) return refusal("validFrom", "A subscription needs the first day it is in force")
    const lastDay = typed(record, "validTo")
    const write: SubscriptionWrite = {
      agreementId,
      body: {
        productId,
        ...(propertyId === undefined ? {} : { propertyId }),
        ...(sharedCollectionPointId === undefined ? {} : { sharedCollectionPointId }),
        // A blank quantity leaves the API's default, one of the product at the place.
        ...(quantity === undefined ? {} : { quantity }),
        validFrom,
        ...(lastDay === undefined ? {} : { validTo: firstDayOut(lastDay) }),
      },
    }
    return write
  },
  toPatchBody: (before, after, context) => {
    // What each field names, not how it is spelled: the row the store mapped
    // carries chips, the row the workspace minted the bare ids the form took,
    // and the two name one product and one place.
    const names = (record: BusinessRecord, key: string, prefix: string) => chipServerId(typed(record, key), prefix, context) ?? typed(record, key)
    if (names(before, "agreementId", AGREEMENT_PREFIX) !== names(after, "agreementId", AGREEMENT_PREFIX)) return refusal("agreementId", "A subscription stays under its agreement")
    if (names(before, "productId", PRODUCT_PREFIX) !== names(after, "productId", PRODUCT_PREFIX)) return refusal("productId", "A subscription keeps its product: end this one and add another")
    if (names(before, "propertyId", PROPERTY_PREFIX) !== names(after, "propertyId", PROPERTY_PREFIX) || names(before, "sharedPointId", SHARED_POINT_PREFIX) !== names(after, "sharedPointId", SHARED_POINT_PREFIX)) {
      return refusal("propertyId", "A subscription keeps its place: end this one and add another")
    }
    if (Number.isNaN(countOf(typed(after, "quantity")))) return refusal("quantity", QUANTITY_REFUSAL)
    return patchOf(before, after, (record) => {
      const lastDay = typed(record, "validTo")
      return {
        // A blank quantity on an edit leaves the stored one alone.
        quantity: countOf(typed(record, "quantity")),
        validFrom: typed(record, "validFrom"),
        validTo: lastDay === undefined ? null : firstDayOut(lastDay),
      }
    })
  },
  create: (client, write) => {
    return create<Subscription>(client, `/agreements/${write.agreementId}/subscriptions`, write.body).then((created) => created.body)
  },
  update: (client, serverId, body) => patch<Subscription>(client, `/subscriptions/${serverId}`, body),
  actions: { [CHANGE_SERVICE]: changeServiceAction, [PAUSE]: pauseAction, [MOVE_PAUSE]: movePauseAction, [CANCEL_PAUSE]: cancelPauseAction, [MOVE_CONTAINERS]: moveContainersAction("subscriptions") },
}

/** Customers → Agreements and Subscriptions: the agreements before the subscriptions that name them. */
export const agreementsModule = {
  ...AGREEMENTS_MODULE,
  resources: [agreementAdapter, subscriptionAdapter],
} satisfies ServerModule

export type { Client }
