// The Sales Contracts a sorting facility sells its grades under (M25 of #293,
// #413), under `commercial.sales-contracts`: a Grade sold to a buyer, one of
// the company's Customers, over a period — so many kilograms at a price per
// tonne in the project's currency, numbered `SC-<n>` in the company's series.
// The buyer is a Customer so that part b's Shipment can bill it through
// Finance's own pipeline, an Agreement and a billable event, and never an
// invoice path of its own.
//
// The price is a chain of effective-dated rows covering the contract's period
// exactly (ADR-0005, `sales_contract_price_no_overlap`): the create writes the
// first over the whole period, `POST /sales-contracts/:id/prices` cuts the row
// in force at a day and writes the next from it (@waste/domain/commodities/
// rules `priceFrom`), only at the chain's end, and a patch of the contract's
// end carries its last price's end with it (`lastPriceEnds`). The start is
// the contract's, so the first row always starts with it. Every write to a
// contract or its prices takes the contract's row lock first, so the chain is
// judged and written by one request at a time.
//
// A contract is cancelled, saying why, when it should never have been; a
// cancelled contract does not change. Ending a contract early is a patch of
// its end. The buyer and the grade are new references on the create alone,
// gated on their status there (@waste/domain/status-gates).
import { Page } from "@waste/contracts/pagination"
import { SalesContract, SalesContractCancel, SalesContractCreate, SalesContractListQuery, SalesContractPatch, SalesContractPriceChange } from "@waste/contracts/commodities"
import type { Tx } from "@waste/db/client"
import { lockRow, nextNumberOf } from "@waste/db/commands/shared"
import { newId } from "@waste/db/ids"
import { salesContract, salesContractPrice } from "@waste/db/schema/commodities"
import { project } from "@waste/db/schema/organisation"
import { stampsOf } from "@waste/db/shapes/times"
import { CONTRACT_CANCELLED, contractCancel, lastPriceEnds, priceFrom } from "@waste/domain/commodities/rules"
import type { SalesContractStatus } from "@waste/domain/commodities/vocabulary"
import { ACTIVE_CUSTOMER_STATUSES } from "@waste/domain/registry/vocabulary"
import { refuseUnless } from "@waste/domain/status-gates"
import { and, asc, eq, inArray } from "drizzle-orm"

import type { Principal } from "../auth/principal"
import { requireProject } from "../auth/projects"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { pageAt } from "../pagination"
import { describeProblem, invalidRequest, problem } from "../problem"
import { scoped } from "../scoped"
import { requireActiveGrade, requireGrade } from "./commodity-grades"
import { periodAfter, periodOf, requireOrdered } from "./periods"
import { requireCustomer } from "./references"

const MODULE = "commercial.sales-contracts"

const ContractPage = Page(SalesContract)

/** A buyer that is no longer active, named on a new contract. */
export const INACTIVE_BUYER = "The customer is inactive; a sales contract needs an active buyer"

const columns = {
  id: salesContract.id,
  projectId: salesContract.projectId,
  number: salesContract.number,
  customerId: salesContract.customerId,
  gradeId: salesContract.gradeId,
  quantityKg: salesContract.quantityKg,
  reference: salesContract.reference,
  terms: salesContract.terms,
  status: salesContract.status,
  cancelReason: salesContract.cancelReason,
  validFrom: salesContract.validFrom,
  validTo: salesContract.validTo,
  createdAt: salesContract.createdAt,
  updatedAt: salesContract.updatedAt,
}

type Row = Pick<typeof salesContract.$inferSelect, keyof typeof columns>

const priceColumns = {
  id: salesContractPrice.id,
  salesContractId: salesContractPrice.salesContractId,
  pricePerTonneMinor: salesContractPrice.pricePerTonneMinor,
  validFrom: salesContractPrice.validFrom,
  validTo: salesContractPrice.validTo,
}

type PriceRow = Pick<typeof salesContractPrice.$inferSelect, keyof typeof priceColumns>

const { find: findContract, get: getContract, list: listContracts } = scoped(salesContract, { noun: "sales contract", reach: "projects", columns })

/** The price chains of the rows, each in order, and each project's currency: two reads for a page. */
async function contractsOf(tx: Tx, companyId: string, rows: readonly Row[]): Promise<SalesContract[]> {
  if (rows.length === 0) return []
  const prices = await tx
    .select(priceColumns)
    .from(salesContractPrice)
    .where(and(eq(salesContractPrice.companyId, companyId), inArray(salesContractPrice.salesContractId, rows.map((row) => row.id))))
    .orderBy(asc(salesContractPrice.validFrom))
  const currencies = new Map(
    (
      await tx
        .select({ id: project.id, currency: project.currency })
        .from(project)
        .where(and(eq(project.companyId, companyId), inArray(project.id, [...new Set(rows.map((row) => row.projectId))])))
    ).map((row) => [row.id, row.currency]),
  )
  return rows.map((row) => ({
    ...row,
    status: row.status as SalesContractStatus,
    currency: currencies.get(row.projectId)!,
    prices: prices.filter((price) => price.salesContractId === row.id).map(({ salesContractId: _, ...price }) => price),
    ...stampsOf(row),
  }))
}

async function pricesOf(tx: Tx, companyId: string, contractId: string): Promise<PriceRow[]> {
  return await tx
    .select(priceColumns)
    .from(salesContractPrice)
    .where(and(eq(salesContractPrice.companyId, companyId), eq(salesContractPrice.salesContractId, contractId)))
    .orderBy(asc(salesContractPrice.validFrom))
}

/** The contract under its row lock, read again under it; the 404 first. */
async function lockedContract(tx: Tx, principal: Principal, id: string): Promise<Row> {
  await getContract(tx, principal, id)
  await lockRow(tx, salesContract, { companyId: principal.companyId, id })
  return (await findContract(tx, principal, id))!
}

async function answer(tx: Tx, companyId: string, id: string): Promise<SalesContract> {
  const [row] = await tx
    .select(columns)
    .from(salesContract)
    .where(and(eq(salesContract.companyId, companyId), eq(salesContract.id, id)))
  return (await contractsOf(tx, companyId, [row!]))[0]!
}

export function salesContractRoutes(deps: RouteDeps) {
  return routes(deps)
    .get(
      "/sales-contracts",
      {
        operationId: "listSalesContracts",
        summary: "The sales contracts",
        description:
          "One page of the contracts selling a grade to a buyer in the projects the caller works in, oldest first (ids are time-ordered), each with its price chain in order and its project's currency. `projectId`, `status`, `customerId` and `gradeId` narrow the page. Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: SalesContractListQuery,
        invalid: ["the project is not one the caller works in", "the status is not one of the two"],
        responses: {
          200: describeJson("One page of sales contracts.", ContractPage),
        },
      },
      async (c) => {
        const { limit, cursor, projectId, status, customerId, gradeId } = c.req.valid("query")
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        const at = pageAt({ cursor, limit })
        const tx = c.get("tx")
        const page = await listContracts(
          tx,
          principal,
          at,
          projectId === undefined ? undefined : eq(salesContract.projectId, projectId),
          status === undefined ? undefined : eq(salesContract.status, status),
          customerId === undefined ? undefined : eq(salesContract.customerId, customerId),
          gradeId === undefined ? undefined : eq(salesContract.gradeId, gradeId),
        )
        return c.json({ ...page, items: await contractsOf(tx, principal.companyId, page.items) })
      },
    )
    .post(
      "/sales-contracts",
      {
        operationId: "createSalesContract",
        summary: "Make a sales contract",
        description:
          "Records a contract selling a grade to a buyer, one of the company's Customers, for a project: the kilograms, the period, and the first price per tonne in integer minor units of the project's currency, which runs over the whole period until a change cuts it (`POST /sales-contracts/{id}/prices`). The buyer's reference and the terms where given. The server mints the id and the number, one past the company's highest.",
        module: MODULE,
        action: "create",
        body: SalesContractCreate,
        invalid: ["the body is missing a field, holds a value of the wrong shape, names a member the server owns, ends before it starts, or names a project the caller does not work in or a customer or grade that is not the company's"],
        responses: {
          201: describeCreated("The contract as it was written, with its first price.", SalesContract),
          409: describeProblem("The customer is inactive, or the grade is retired."),
        },
      },
      async (c) => {
        const { pricePerTonneMinor, ...values } = c.req.valid("json")
        const principal = c.get("principal")
        requireProject(principal, values.projectId)
        const tx = c.get("tx")
        const { companyId } = principal
        const buyer = await requireCustomer(tx, companyId, values.customerId)
        const grade = await requireGrade(tx, companyId, values.gradeId)
        // Every 400 above, every 409 below.
        refuseUnless(buyer, ACTIVE_CUSTOMER_STATUSES, INACTIVE_BUYER)
        requireActiveGrade(grade)
        const period = periodOf(values)
        const number = await nextNumberOf(tx, salesContract, companyId)
        const id = newId()
        await tx.insert(salesContract).values({ ...values, ...period, id, companyId, number, status: "open" })
        await tx.insert(salesContractPrice).values({ id: newId(), companyId, projectId: values.projectId, salesContractId: id, pricePerTonneMinor, ...period })
        return created(c, "/sales-contracts", await answer(tx, companyId, id))
      },
    )
    .get(
      "/sales-contracts/:id",
      {
        operationId: "getSalesContract",
        summary: "One sales contract",
        description: "One contract of the projects the caller works in, with its price chain in order and its project's currency.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The contract.", SalesContract),
          404: describeProblem("No sales contract with that id in the projects the caller works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const principal = c.get("principal")
        const tx = c.get("tx")
        const row = await getContract(tx, principal, id)
        return c.json((await contractsOf(tx, principal.companyId, [row]))[0]!)
      },
    )
    .patch(
      "/sales-contracts/:id",
      {
        operationId: "patchSalesContract",
        summary: "Change a sales contract's kilograms, terms or end",
        description:
          "Changes the kilograms, the buyer's reference, the terms or the end of an open contract; a null clears the reference or the terms, and a null end runs it on. The last price ends with the contract. The start, the buyer, the grade and the project are the contract's, and a price changes through `POST /sales-contracts/{id}/prices`.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: SalesContractPatch,
        invalid: ["the patch is empty, names a field the caller does not own, or ends the contract on or before its first day"],
        responses: {
          200: describeJson("The contract as it now stands.", SalesContract),
          404: describeProblem("No sales contract with that id in the projects the caller works in."),
          409: describeProblem("The contract is cancelled, or its last price starts on or after the new end."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const patch = c.req.valid("json")
        const principal = c.get("principal")
        const tx = c.get("tx")
        const { companyId } = principal
        const found = await lockedContract(tx, principal, id)
        if (found.status === "cancelled") throw problem(409, { detail: CONTRACT_CANCELLED })
        if (patch.validTo !== undefined) {
          requireOrdered(periodAfter(found, patch))
          const moved = lastPriceEnds(await pricesOf(tx, companyId, id), patch.validTo)
          if (moved.kind === "refuse") throw problem(409, { detail: moved.sentence })
          if (moved.kind === "move") {
            await tx
              .update(salesContractPrice)
              .set({ validTo: moved.validTo })
              .where(and(eq(salesContractPrice.companyId, companyId), eq(salesContractPrice.id, moved.id)))
          }
        }
        await tx
          .update(salesContract)
          .set(patch)
          .where(and(eq(salesContract.companyId, companyId), eq(salesContract.id, id)))
        return c.json(await answer(tx, companyId, id))
      },
    )
    .post(
      "/sales-contracts/:id/prices",
      {
        operationId: "changeSalesContractPrice",
        summary: "Change a sales contract's price from a day",
        description:
          "Sets the price per tonne from a day inside the contract's period: the price in force on the day ends there and the new one runs from it to where that one ran. A price changes only after the last change — the chain is changed at its end and never rewritten — so a day on or before the start of the latest price is refused. Answers the contract with its chain.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: SalesContractPriceChange,
        invalid: ["the body is missing a field, holds a value of the wrong shape, or gives a day outside the contract's period"],
        responses: {
          200: describeJson("The contract with its price chain as it now stands.", SalesContract),
          404: describeProblem("No sales contract with that id in the projects the caller works in."),
          409: describeProblem("The contract is cancelled, or a price from that day or a later one is already set."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { validFrom, pricePerTonneMinor } = c.req.valid("json")
        const principal = c.get("principal")
        const tx = c.get("tx")
        const { companyId } = principal
        const found = await lockedContract(tx, principal, id)
        if (found.status === "cancelled") throw problem(409, { detail: CONTRACT_CANCELLED })
        const change = priceFrom(found, await pricesOf(tx, companyId, id), validFrom)
        if (change.kind === "refuse") {
          if (change.status === 400) throw invalidRequest("body", [{ path: "validFrom", message: change.sentence }])
          throw problem(409, { detail: change.sentence })
        }
        // The cut first, so the new row's period is clear of it when the exclusion constraint looks.
        if (change.cut !== null) {
          await tx
            .update(salesContractPrice)
            .set({ validTo: change.cut.validTo })
            .where(and(eq(salesContractPrice.companyId, companyId), eq(salesContractPrice.id, change.cut.id)))
        }
        await tx.insert(salesContractPrice).values({ id: newId(), companyId, projectId: found.projectId, salesContractId: id, pricePerTonneMinor, ...change.added })
        return c.json(await answer(tx, companyId, id))
      },
    )
    .post(
      "/sales-contracts/:id/cancel",
      {
        operationId: "cancelSalesContract",
        summary: "Cancel a sales contract",
        description:
          "Cancels a contract that should never have been, saying why; a contract that ends early has its end moved instead. A cancelled contract does not change. Cancelling a cancelled contract answers it unchanged.",
        module: MODULE,
        action: "edit",
        params: IdParam,
        body: SalesContractCancel,
        invalid: ["the body holds a value of the wrong shape or is missing the reason"],
        responses: {
          200: describeJson("The contract as it now stands; a contract cancelled already is answered unchanged.", SalesContract),
          404: describeProblem("No sales contract with that id in the projects the caller works in."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const { reason } = c.req.valid("json")
        const principal = c.get("principal")
        const tx = c.get("tx")
        const { companyId } = principal
        const found = await lockedContract(tx, principal, id)
        const transition = contractCancel(found.status as SalesContractStatus)
        if (transition.kind === "move") {
          await tx
            .update(salesContract)
            .set({ status: transition.to, cancelReason: reason })
            .where(and(eq(salesContract.companyId, companyId), eq(salesContract.id, id)))
        }
        return c.json(await answer(tx, companyId, id))
      },
    )
}
