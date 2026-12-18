// What the company pays a provider (Issue #112, ADR-0005): the Service
// Provider Price under an assignment. `GET /service-provider-prices` lists
// them, `POST /service-provider-prices` writes the first row of a chain,
// `GET`/`PATCH /service-provider-prices/:id` read and amend one, and `POST
// /service-provider-prices/:id/index` indexes it. No delete: a price ends by
// `validTo`, and a settlement line quotes the price it was calculated at.
//
// A price is "the contractually locked bid and the indexed current fee",
// per product, under one assignment — provider and area at once — in the
// project's currency, which the create does not take. It is effective-dated,
// one price of an assignment and a product in force at a time
// (`service_provider_price_no_overlap`), and its period lies inside its
// assignment's — routes/periods.ts's two rules under the assignment's row
// lock: a price put outside is a 400 naming the bound, an assignment
// shortened under its prices a 409 counting them (routes/service-areas.ts).
// A price is a new reference to its product, so the product is `active`
// (@waste/domain/status-gates, #79), as a price row's is.
//
// Indexation is a new row and never an update (§7.18): the fee on a day is
// a `validOn` read, so a settlement recalculated for March after a June
// indexation reads March's fee, and the prototype's indexation history is
// the chain of rows through `indexedFromId`. `index` ends this row on
// `appliedFrom` and writes the next from it — the same assignment, product,
// bid and currency, the fee `round(base × (1 + basisPoints / 10 000))` half
// away from zero over the bid or the fee it replaces (@waste/domain/finance/
// money, `indexedFee`), the label, the basis points and what was multiplied,
// and the old row's end as its own — under the assignment's lock and then
// the row's, the order a price's create and patch take them (the successor's
// key into the assignment asks its key share, so the reverse could
// deadlock), so two indexations of one row take turns and the chain never
// forks. The row is judged by the plan the Apply index over many prices runs
// (routes/indexation.ts): one fee, one pair of range refusals, and a product
// no longer active refused (409, @waste/domain/status-gates) since the successor is a
// new reference to it. The bid is
// set on the first row and copied onto every indexed one; the patch never
// takes it, and the fee moves through `index` alone. A day at or before the
// row's start is a 400 on `appliedFrom`, since the index applies inside the
// price's period; a day at or after an end the row already has is a 409,
// since that row is over and the one in force is the one to index. The new
// row cannot overlap another: its period is the tail of the row it splits,
// which the constraint already held clear of every other row, and a create
// racing for that ground waits on the old row's committed version and loses
// to it — so the indexed insert runs bare, and `service_provider_price_no_overlap`
// answering there would be the 409 naming a constraint, the signal a rule
// above is broken, not a sentence to write.
//
// `POST /service-provider-prices/index` is the same Apply index over many
// prices at once (#291 C8, row 13.6): every price under one provider's
// assignments in the caller's projects, or under one award, judged by the
// domain's `planIndexation` (@waste/domain/finance/indexation) as
// routes/price-lists.ts judges a list's rows, over the bid or the fee as the
// body's base says. A price that starts on the day or later, or whose
// product is no longer active, is left with its reason; `dryRun` previews.
// A write holds the scope's assignments' locks and then the prices', each in
// id order, the order the single index takes them, and reads the prices again
// under them, so a bulk index and a single one of a price take turns and the
// chain never forks; the successors run bare for the reason the single
// index's does, and are written in batches (routes/indexation.ts).
//
// Two scopes, as routes/service-areas.ts has them (auth/provider.ts, §7.22):
// the office reads and writes the prices of its projects; a Service
// Provider's manager reads the prices under its own assignments and no
// other, and writes nothing here, since the company sets what it pays. The
// grant is `commercial.service-provider-prices` throughout.
import { IndexResult } from "@waste/contracts/finance"
import { Page, PageRequest } from "@waste/contracts/pagination"
import {
  ServiceProviderPrice,
  ServiceProviderPriceBulkIndex,
  ServiceProviderPriceCreate,
  ServiceProviderPriceIndex,
  ServiceProviderPriceListQuery,
  ServiceProviderPricePatch,
  ServiceProviderPriceStanding,
} from "@waste/contracts/service-provider-prices"
import type { Tx } from "@waste/db/client"
import { validOn } from "@waste/db/query/valid-on"
import { product } from "@waste/db/schema/catalogue"
import { serviceAreaAssignment, serviceProviderPrice } from "@waste/db/schema/finance"
import { indexedOf, planIndexation } from "@waste/domain/finance/indexation"
import { priceEnded, priceEndedBy } from "@waste/domain/finance/transitions"
import { refuseUnofferedProduct } from "@waste/domain/registry/catalogue"
import { and, asc, eq, exists, gt, inArray, isNull, or, sql, type SQL } from "drizzle-orm"
import { newId } from "@waste/db/ids"
import { lockRow, refuseOverlap } from "@waste/db/commands/shared"
import { projectCurrency, projectTodays } from "@waste/db/query/project-clock"
import { periodOn } from "@waste/domain/periods"
import { stampsOf } from "@waste/db/shapes/times"

import type { Principal } from "../auth/principal"
import { projectIdsOf, requireProject } from "../auth/projects"
import { reachesThroughAssignments } from "../auth/provider"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { mapPage, pageAt } from "../pagination"
import { describeProblem, invalidRequest, problem } from "../problem"
import { scoped } from "../scoped"
import { answerOf, batchesOf, INDEX_BELOW_ZERO, INDEX_TOO_LARGE, lockInBatches, productStatuses, refusePlan } from "./indexation"
import { periodAfter, periodOf, requireWithin } from "./periods"
import { requireProduct, requireServiceAreaAssignment, requireServiceProvider } from "./references"

const MODULE = "commercial.service-provider-prices"
const PricePage = Page(ServiceProviderPrice)
const StandingPage = Page(ServiceProviderPriceStanding)

const columns = {
  id: serviceProviderPrice.id,
  projectId: serviceProviderPrice.projectId,
  serviceAreaAssignmentId: serviceProviderPrice.serviceAreaAssignmentId,
  productId: serviceProviderPrice.productId,
  bidMinor: serviceProviderPrice.bidMinor,
  unitPriceMinor: serviceProviderPrice.unitPriceMinor,
  currency: serviceProviderPrice.currency,
  indexedFromId: serviceProviderPrice.indexedFromId,
  indexLabel: serviceProviderPrice.indexLabel,
  indexBasisPoints: serviceProviderPrice.indexBasisPoints,
  indexBase: serviceProviderPrice.indexBase,
  notes: serviceProviderPrice.notes,
  validFrom: serviceProviderPrice.validFrom,
  validTo: serviceProviderPrice.validTo,
  createdAt: serviceProviderPrice.createdAt,
  updatedAt: serviceProviderPrice.updatedAt,
}

type Row = Pick<typeof serviceProviderPrice.$inferSelect, keyof typeof columns>

/** The price on the wire. `indexBase` is text with a CHECK in the database and an enum here, both off the one vocabulary tuple. */
function priceOf(row: Row): ServiceProviderPrice {
  return {
    id: row.id,
    projectId: row.projectId,
    serviceAreaAssignmentId: row.serviceAreaAssignmentId,
    productId: row.productId,
    bidMinor: row.bidMinor,
    unitPriceMinor: row.unitPriceMinor,
    currency: row.currency,
    indexedFromId: row.indexedFromId,
    indexLabel: row.indexLabel,
    indexBasisPoints: row.indexBasisPoints,
    indexBase: row.indexBase,
    notes: row.notes,
    validFrom: row.validFrom,
    validTo: row.validTo,
    ...stampsOf(row),
  }
}

/**
 * A page of prices as the provider they pay reads them: each named by its
 * product's name and unit — two columns of the product, nothing else of it —
 * and its period read on its project's day. One statement for the page's
 * products and one for its projects' days, however many prices it holds.
 */
async function standingsOf(tx: Tx, companyId: string, rows: readonly Row[], now: Date): Promise<ServiceProviderPriceStanding[]> {
  if (rows.length === 0) return []
  const productIds = [...new Set(rows.map((row) => row.productId))]
  const products = await tx
    .select({ id: product.id, name: product.name, unit: product.unit })
    .from(product)
    .where(and(eq(product.companyId, companyId), inArray(product.id, productIds)))
  const named = new Map(products.map((row) => [row.id, row]))
  const todays = await projectTodays(tx, companyId, [...new Set(rows.map((row) => row.projectId))], now)
  return rows.map((row) => {
    const of = named.get(row.productId)
    const readOn = todays.get(row.projectId)
    if (of === undefined || readOn === undefined) throw new Error(`service provider price ${row.id} names a product or a project its company does not hold`)
    return {
      id: row.id,
      serviceAreaAssignmentId: row.serviceAreaAssignmentId,
      productId: row.productId,
      productName: of.name,
      productUnit: of.unit,
      bidMinor: row.bidMinor,
      unitPriceMinor: row.unitPriceMinor,
      currency: row.currency,
      indexedFromId: row.indexedFromId,
      indexLabel: row.indexLabel,
      indexBasisPoints: row.indexBasisPoints,
      indexBase: row.indexBase,
      validFrom: row.validFrom,
      validTo: row.validTo,
      standing: periodOn(row, readOn),
      readOn,
    }
  })
}

/** `EXCLUDE USING gist (company_id, service_area_assignment_id, product_id, daterange)`: one price of an assignment and a product is in force at a time; an indexation is the next row. */
const PRICE_RUNNING = "service_provider_price_no_overlap"
const PRICE_RUNNING_SENTENCE = "This assignment already prices this product over part of that period; end it first"

/** What a price put outside its assignment's period is refused with, at the bound the caller chose. */
export const OUTSIDE_ASSIGNMENT = "Outside the assignment's period"

/** What an indexation applied on or before the row's start is refused with, at `appliedFrom`. */
export const INDEX_OUTSIDE_PERIOD = "The index applies inside the price's period"

/** The two sentences an index past what a price holds is told, shared with the Apply index over many prices (routes/indexation.ts). */
export { INDEX_BELOW_ZERO, INDEX_TOO_LARGE }

/**
 * The prices the caller reads: the office's projects' (`inProjects`), or,
 * for a provider's account, the prices under the assignments naming its own
 * provider, through `exists` over the assignment (auth/provider.ts).
 */
const readable = (tx: Tx, principal: Principal) =>
  and(eq(serviceProviderPrice.companyId, principal.companyId), reachesThroughAssignments(tx, principal, serviceProviderPrice, eq(serviceAreaAssignment.id, serviceProviderPrice.serviceAreaAssignmentId)))

/** The prices: read as `readable` reaches them, written in the office's projects and no other (`writable`, `findPrice`), since the company sets what it pays. */
const {
  scope: writable,
  noSuch: noSuchPrice,
  get: getPrice,
  commanded: findPrice,
  list: listPrices,
} = scoped(serviceProviderPrice, { noun: "service provider price", reach: "projects", reads: readable, place: "this account reaches", columns })

const underProvider = (tx: Tx, companyId: string, serviceProviderId: string) =>
  exists(
    tx
      .select({ one: sql`1` })
      .from(serviceAreaAssignment)
      .where(and(eq(serviceAreaAssignment.companyId, companyId), eq(serviceAreaAssignment.id, serviceProviderPrice.serviceAreaAssignmentId), eq(serviceAreaAssignment.serviceProviderId, serviceProviderId))),
  )

export function serviceProviderPriceRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/service-provider-prices",
      {
        operationId: "listServiceProviderPrices",
        summary: "The service provider prices the caller reaches",
        description:
          "One page of service provider prices, oldest first (ids are time-ordered). An office account reads the prices of the projects it works in; a service provider's account, which works in no project, reads the prices under the assignments naming its own provider and no other. `projectId` narrows it to one of the caller's projects; naming another is refused. `serviceAreaAssignmentId` narrows it to one assignment's, `serviceProviderId` to the prices under every assignment naming that provider, `productId` to one product's, and `validOn` to the prices in force on that day, `validFrom` inclusive and `validTo` exclusive — which is how the fee on a day is read across an indexation. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: ServiceProviderPriceListQuery,
        invalid: ["`validOn` is not a calendar day", "a filter is not an id", "`projectId` is not a project this account works in"],
        responses: {
          200: describeJson("One page of service provider prices.", PricePage),
        },
      },
      async (c) => {
        const { limit, cursor, projectId, serviceAreaAssignmentId, serviceProviderId, productId, validOn: day } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const tx = c.get("tx")
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        const page = await listPrices(
          tx,
          principal,
          at,
          projectId === undefined ? undefined : eq(serviceProviderPrice.projectId, projectId),
          serviceAreaAssignmentId === undefined ? undefined : eq(serviceProviderPrice.serviceAreaAssignmentId, serviceAreaAssignmentId),
          serviceProviderId === undefined ? undefined : underProvider(tx, principal.companyId, serviceProviderId),
          productId === undefined ? undefined : eq(serviceProviderPrice.productId, productId),
          day === undefined ? undefined : validOn(serviceProviderPrice, day),
        )
        return c.json(mapPage(page, priceOf))
      },
    )
    .get(
      "/service-provider-prices/standings",
      {
        operationId: "listServiceProviderPriceStandings",
        summary: "The service provider prices the caller reaches, named and read on their project's day",
        description:
          "One page of the prices the caller reaches, oldest first, as the provider they pay reads them in its own workspace: each with its product's name and the unit its fee is per — nothing else of the product, whose customer price is the office's — the bid, the current fee, the indexation that made it, its period (`validTo` the first day out) and where that period stands on its project's day (`upcoming`, `in-force`, `ended`), with the day it was read on. The price's notes are the office's and are not here. An office account reads the prices of the projects it works in; a service provider's account the prices under the assignments naming its own provider and no other. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: PageRequest,
        responses: {
          200: describeJson("One page of the prices, named and read on their project's day.", StandingPage),
        },
      },
      async (c) => {
        const { limit, cursor } = c.req.valid("query")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const page = await listPrices(tx, principal, pageAt({ cursor, limit }))
        return c.json({ items: await standingsOf(tx, principal.companyId, page.items, deps.now()), nextCursor: page.nextCursor })
      },
    )
    .post(
      "/service-provider-prices",
      {
        operationId: "createServiceProviderPrice",
        summary: "Write a service provider price",
        description:
          "Writes the first row of a price chain under one assignment, which must be an assignment of a project the caller works in (400 on `serviceAreaAssignmentId`; the body names no project, since the assignment's is the price's): the product, a product of that project (400 on `productId`) and `active`, since a price is a new reference to it (409 otherwise); the bid in minor units, contractually locked from here on; the current fee, the bid when absent; and the period, half-open and inside the assignment's (400 on the bound outside). The currency is the project's and is not in the body. One price of an assignment and a product is in force at a time, so a period overlapping one is refused (409, `This assignment already prices this product over part of that period; end it first`); a new fee is not a second row here but an indexation, `POST /service-provider-prices/{id}/index`. The server mints the id.",
        module: MODULE,
        action: "create",
        body: ServiceProviderPriceCreate,
        invalid: ["the body is missing a field, names a member the server owns (the currency and the index columns included), ends on or before the day it starts, puts a bound outside the assignment's period, or names an assignment outside the caller's projects or a product that is not the assignment's project's"],
        responses: {
          201: describeCreated("The price as it was written.", ServiceProviderPrice),
          409: describeProblem("The product is not active, or the assignment already prices this product over part of that period."),
        },
      },
      async (c) => {
        const values = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")

        // The assignment's lock, then the assignment: a price being added and
        // the assignment being shortened are the two halves of one rule
        // (routes/periods.ts). An id nobody minted locks nothing and is the
        // 400 the check below spells.
        await lockRow(tx, serviceAreaAssignment, { companyId: principal.companyId, id: values.serviceAreaAssignmentId })
        const assignment = await requireServiceAreaAssignment(tx, { companyId: principal.companyId, projectId: projectIdsOf(principal) }, values.serviceAreaAssignmentId)
        const within = { companyId: principal.companyId, projectId: assignment.projectId }
        const productStatus = await requireProduct(tx, within, values.productId)
        requireWithin(assignment, periodOf(values), OUTSIDE_ASSIGNMENT)

        // Every 400 above, every 409 below (@waste/domain/status-gates).
        refuseUnofferedProduct(productStatus)
        const currency = await projectCurrency(tx, principal.companyId, assignment.projectId)
        const [row] = await refuseOverlap({ [PRICE_RUNNING]: PRICE_RUNNING_SENTENCE }, () =>
          tx
            .insert(serviceProviderPrice)
            .values({
              ...values,
              id: newId(),
              companyId: principal.companyId,
              projectId: assignment.projectId,
              unitPriceMinor: values.unitPriceMinor ?? values.bidMinor,
              currency,
            })
            .returning(columns),
        )
        return created(c, "/service-provider-prices", priceOf(row))
      },
    )
    .post(
      "/service-provider-prices/index",
      {
        operationId: "indexServiceProviderPrices",
        summary: "Apply an index to many service provider prices",
        description:
          "Applies an index from `appliedFrom` to every price under one provider's assignments in the projects the caller works in (`serviceProviderId`) or under one award (`serviceAreaAssignmentId`, of a project the caller works in), exactly one of the two, each as the single `POST /service-provider-prices/{id}/index` writes it: a price in force on that day that started before it is ended on it and its successor written with the same assignment, product, bid, currency and end, the fee `round(base × (1 + basisPoints / 10 000))` half away from zero over the bid or the current fee (`base`), `indexedFromId` naming the price, the label, the basis points and the base. A price that starts on `appliedFrom` (`starts-on-index-day`), starts after it (`scheduled`), or whose product is no longer active (`product-not-active`) is left as it is and answered with why; a price that ended on or before the day is not in the answer. `dryRun: true` is the preview: the same lines, 200, nothing written. Otherwise the plan is written and answered 201 without `Location`, each indexed line naming its successor. Held under the scope's assignments' locks and then the prices', so a bulk index and a single one take turns.",
        module: MODULE,
        action: "edit",
        body: ServiceProviderPriceBulkIndex,
        invalid: ["the body is missing a field, names a member the server owns, names both a provider and an award or neither, names a provider not of this company or an award outside the caller's projects, gives a base outside the two, or gives basis points that take a fee below zero or past 2147483647 minor units"],
        responses: {
          200: describeJson("The preview: what each price would become, nothing written.", IndexResult),
          201: describeJson("What each price became, each indexed line naming its successor.", IndexResult),
          409: describeProblem("No price in scope runs into `appliedFrom` from an earlier day, so a write would index nothing."),
        },
      },
      async (c) => {
        const index = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const dryRun = index.dryRun === true

        let asked: SQL
        if (index.serviceAreaAssignmentId !== undefined) {
          await requireServiceAreaAssignment(tx, { companyId: principal.companyId, projectId: projectIdsOf(principal) }, index.serviceAreaAssignmentId)
          asked = eq(serviceProviderPrice.serviceAreaAssignmentId, index.serviceAreaAssignmentId)
        } else {
          const serviceProviderId = index.serviceProviderId!
          await requireServiceProvider(tx, principal.companyId, serviceProviderId)
          asked = underProvider(tx, principal.companyId, serviceProviderId)
        }
        const inPlan = and(writable(principal), asked, or(isNull(serviceProviderPrice.validTo), gt(serviceProviderPrice.validTo, index.appliedFrom)))
        // No parent row holds the scope, so a write locks what it reads until the set read under the locks is the set locked: a single index that committed while this waited wrote a successor this has not locked yet. Each round takes the assignments' locks before the prices', the order a price's create and patch take them, since a successor's key into its assignment asks the assignment's key share and the reverse order could deadlock.
        let rows = await tx.select(columns).from(serviceProviderPrice).where(inPlan).orderBy(asc(serviceProviderPrice.id))
        const lockedAssignments = new Set<string>()
        const lockedPrices = new Set<string>()
        while (!dryRun && rows.some((row) => !lockedPrices.has(row.id))) {
          const assignments = rows.map((row) => row.serviceAreaAssignmentId).filter((assignmentId) => !lockedAssignments.has(assignmentId))
          await lockInBatches(tx, serviceAreaAssignment, principal.companyId, assignments)
          for (const assignmentId of assignments) lockedAssignments.add(assignmentId)
          const prices = rows.map((row) => row.id).filter((priceId) => !lockedPrices.has(priceId))
          await lockInBatches(tx, serviceProviderPrice, principal.companyId, prices)
          for (const priceId of prices) lockedPrices.add(priceId)
          rows = await tx.select(columns).from(serviceProviderPrice).where(inPlan).orderBy(asc(serviceProviderPrice.id))
        }
        const statuses = await productStatuses(tx, principal, rows.map((row) => row.productId))
        const plan = planIndexation(
          rows.map((row) => ({
            id: row.id,
            validFrom: row.validFrom,
            validTo: row.validTo,
            baseMinor: index.base === "bid" ? row.bidMinor : row.unitPriceMinor,
            unitPriceMinor: row.unitPriceMinor,
            productActive: statuses.get(row.productId) === "active",
          })),
          index.appliedFrom,
          index.basisPoints,
        )
        refusePlan(plan, index.appliedFrom, dryRun)
        const byId = new Map(rows.map((row) => [row.id, row]))
        const productOf = (priceId: string) => byId.get(priceId)!.productId
        if (dryRun) return c.json(answerOf(index, plan, productOf, new Map()), 200)

        const indexed = indexedOf(plan)
        const successors = new Map(indexed.map((verdict) => [verdict.id, newId()]))
        for (const batch of batchesOf(indexed)) {
          await tx
            .update(serviceProviderPrice)
            .set({ validTo: index.appliedFrom })
            .where(and(writable(principal), inArray(serviceProviderPrice.id, batch.map((verdict) => verdict.id))))
          // Each successor takes the tail of the price just ended: the insert runs bare, as the single index's (the header says why).
          await tx.insert(serviceProviderPrice).values(
            batch.map((verdict) => {
              const old = byId.get(verdict.id)!
              return {
                id: successors.get(verdict.id)!,
                companyId: principal.companyId,
                projectId: old.projectId,
                serviceAreaAssignmentId: old.serviceAreaAssignmentId,
                productId: old.productId,
                bidMinor: old.bidMinor,
                unitPriceMinor: verdict.toMinor,
                currency: old.currency,
                indexedFromId: old.id,
                indexLabel: index.label,
                indexBasisPoints: index.basisPoints,
                indexBase: index.base,
                notes: null,
                validFrom: index.appliedFrom,
                validTo: old.validTo,
              }
            }),
          )
        }
        return c.json(answerOf(index, plan, productOf, successors), 201)
      },
    )
    .get(
      "/service-provider-prices/:id",
      {
        operationId: "getServiceProviderPrice",
        summary: "One service provider price",
        description:
          "One price the caller reaches: of a project an office account works in, or under an assignment naming a service provider account's own provider. A price outside that is a price that does not exist here.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The price.", ServiceProviderPrice),
          404: describeProblem("No service provider price with that id this account reaches."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const row = await getPrice(tx, c.get("principal"), id)
        return c.json(priceOf(row))
      },
    )
    .patch(
      "/service-provider-prices/:id",
      {
        operationId: "patchServiceProviderPrice",
        summary: "Amend a service provider price",
        description:
          "Changes the notes or the end of one price of a project the caller works in; every field is optional and at least one must be given. The bid never changes — it is contractually locked — and the fee moves through `POST /service-provider-prices/{id}/index` alone; the assignment, the product, the start and the project are not patchable either. Moving the end is held under the assignment's lock and then the price's: the end still comes after the start, the price still lies inside the assignment's period (400 on `validTo`), and the price still overlaps no other row of the chain (409): a reopened or lengthened row meeting the indexed one after it is refused there. A service provider's account changes nothing here.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: ServiceProviderPricePatch,
        invalid: ["the patch is empty, names a field the caller does not own (the bid, the fee, the assignment, the product and the start included), ends on or before the day the price starts, or puts the end outside the assignment's period"],
        responses: {
          200: describeJson("The price as it now stands.", ServiceProviderPrice),
          404: describeProblem("No service provider price with that id in the projects this account works in."),
          409: describeProblem("Another price of the assignment and the product is in force over part of the new period."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")

        // The price is read once to learn its assignment, then both locks are
        // taken from the top down — the assignment before the price, as the
        // assignment's patch and the price's create take them — and the price
        // is read again under them, so an assignment shortened while this
        // waited is what the end is held inside (routes/periods.ts).
        const named = await findPrice(tx, principal, id)
        if (named === undefined) throw noSuchPrice(id)
        await lockRow(tx, serviceAreaAssignment, { companyId: principal.companyId, id: named.serviceAreaAssignmentId })
        await lockRow(tx, serviceProviderPrice, { companyId: principal.companyId, id })
        const current = await findPrice(tx, principal, id)
        if (current === undefined) throw noSuchPrice(id)
        if (patch.validTo !== undefined) {
          // The stored assignment, read the way the create reads a named one: the price's project is the assignment's by the composite key, so the check finds it.
          const assignment = await requireServiceAreaAssignment(tx, { companyId: principal.companyId, projectId: current.projectId }, current.serviceAreaAssignmentId)
          requireWithin(assignment, periodAfter(current, patch), OUTSIDE_ASSIGNMENT)
        }
        const [row] = await refuseOverlap({ [PRICE_RUNNING]: PRICE_RUNNING_SENTENCE }, () =>
          tx
            .update(serviceProviderPrice)
            .set(patch)
            .where(and(writable(principal), eq(serviceProviderPrice.id, id)))
            .returning(columns),
        )
        if (row === undefined) throw noSuchPrice(id)
        return c.json(priceOf(row))
      },
    )
    .post(
      "/service-provider-prices/:id/index",
      {
        operationId: "indexServiceProviderPrice",
        summary: "Index a service provider price",
        description:
          "Applies an indexation to one price of a project the caller works in, as a new row and never an update: this row is ended on `appliedFrom` and the next is written from it with the same assignment, product, bid and currency, the new fee — `round(base × (1 + basisPoints / 10 000))` in minor units, half away from zero, `base` the locked bid or the fee this row carries (`bid` or `current-fee`, the latter compounding earlier indexations) — `indexedFromId` naming this row, the label, the basis points (negative is a deflator) and the base, and this row's end as its own, so the fee on any day stays a read of the row in force on it and the chain through `indexedFromId` is the history. `appliedFrom` is after this row's start (400 on `appliedFrom`, `The index applies inside the price's period`); a row already ended on or before `appliedFrom` is over and not the one to index (409, `This price was valid to 2026-12-31; index the price in force`, its end named by its last day in, as the office reads it). A price whose product is no longer active takes no index, since the next row is a new reference to it (409). Held under the assignment's lock and then the row's, so two indexations take turns. Answers the new row, 201 with `Location`, since a row was made.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: ServiceProviderPriceIndex,
        invalid: ["the body is missing a field, names a member the server owns, gives a base outside the two, applies the index on or before the row's start, or gives basis points that take the fee below zero or past 2147483647 minor units"],
        responses: {
          201: describeCreated("The indexed price, the new row of the chain.", ServiceProviderPrice),
          404: describeProblem("No service provider price with that id in the projects this account works in."),
          409: describeProblem("The price already ended on or before the day the index applies from, or its product is not active."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const index = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")

        // The price is read once to learn its assignment, then both locks are
        // taken from the top down, as the price's patch and create take them —
        // the successor's key into the assignment asks its key share, so the
        // reverse order could deadlock with a patch — and the price is read
        // again under them, so two indexations of one row take turns and the
        // second sees the end the first wrote.
        const named = await findPrice(tx, principal, id)
        if (named === undefined) throw noSuchPrice(id)
        await lockRow(tx, serviceAreaAssignment, { companyId: principal.companyId, id: named.serviceAreaAssignmentId })
        await lockRow(tx, serviceProviderPrice, { companyId: principal.companyId, id })
        const current = await findPrice(tx, principal, id)
        if (current === undefined) throw noSuchPrice(id)
        if (index.appliedFrom <= current.validFrom) throw invalidRequest("body", [{ path: "appliedFrom", message: INDEX_OUTSIDE_PERIOD }])
        // The row judged by the plan the Apply index over many prices runs (routes/indexation.ts), its end set aside: a fee past what a price holds is the basis points' 400, judged before the 409 an ended row earns, which needs the body's day too.
        const statuses = await productStatuses(tx, principal, [current.productId])
        const plan = planIndexation(
          [{ id: current.id, validFrom: current.validFrom, validTo: null, baseMinor: index.base === "bid" ? current.bidMinor : current.unitPriceMinor, unitPriceMinor: current.unitPriceMinor, productActive: statuses.get(current.productId) === "active" }],
          index.appliedFrom,
          index.basisPoints,
        )
        if (plan.outOfRange !== undefined) throw invalidRequest("body", [{ path: "basisPoints", message: plan.outOfRange.problem === "below-zero" ? INDEX_BELOW_ZERO : INDEX_TOO_LARGE }])
        // The row in force is the one to index; the refusal names the end by its last day in, as the office reads a period (#281).
        if (current.validTo !== null && priceEndedBy(current.validTo, index.appliedFrom)) throw problem(409, { detail: priceEnded(current.validTo) })
        // The successor is a new reference to its product, which is active (@waste/domain/status-gates), as the bulk index skips it.
        const [verdict] = plan.verdicts
        if (verdict.outcome !== "indexed") {
          refuseUnofferedProduct(statuses.get(current.productId))
          throw new Error(`price ${id} was not indexed: ${verdict.reason}`)
        }
        const fee = verdict.toMinor

        await tx
          .update(serviceProviderPrice)
          .set({ validTo: index.appliedFrom })
          .where(and(writable(principal), eq(serviceProviderPrice.id, id)))
        // The new row takes the tail of the one just ended, ground the constraint held clear of every other row: no overlap is reachable here (the header says why), so the insert runs bare.
        const [row] = await tx
          .insert(serviceProviderPrice)
          .values({
            id: newId(),
            companyId: principal.companyId,
            projectId: current.projectId,
            serviceAreaAssignmentId: current.serviceAreaAssignmentId,
            productId: current.productId,
            bidMinor: current.bidMinor,
            unitPriceMinor: fee,
            currency: current.currency,
            indexedFromId: current.id,
            indexLabel: index.label,
            indexBasisPoints: index.basisPoints,
            indexBase: index.base,
            notes: null,
            validFrom: index.appliedFrom,
            validTo: current.validTo,
          })
          .returning(columns)
        return created(c, "/service-provider-prices", priceOf(row))
      },
    )
}
