// The portal's reads (#383) against a real database: a Property's containers
// and collection days behind the Property's parties, and the Customer's
// Tickets and Invoices behind the Customer they name. Ida rents the home at
// Parkvej 18 and Ole owns it, so both are parties to it: they see the same
// containers and days, and neither sees the other's cases or bills.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"

import { BillingRunDetail } from "@waste/contracts/billing"
import { InvoiceDetail } from "@waste/contracts/invoices"
import { Page } from "@waste/contracts/pagination"
import { PortalCollectionDays, PortalContainers, PortalInvoice, PortalTicket, PortalTicketDetail } from "@waste/contracts/portal"
import { Ticket } from "@waste/contracts/tickets"
import { createDb, type Database } from "@waste/db/client"
import { agreement, subscription } from "@waste/db/schema/agreements"
import { containerType, product, wasteFraction } from "@waste/db/schema/catalogue"
import { container, containerServicePlacement } from "@waste/db/schema/containers"
import { customer, property, propertyParty } from "@waste/db/schema/customers"
import { portalAccount } from "@waste/db/schema/portal"
import { collectionGroup, collectionGroupContainer, routeScheme } from "@waste/db/schema/route-schemes"
import { withCompany } from "@waste/db/tenant"

import { createApp } from "../app"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { readProblem } from "./read-problem"
import { dropTenant, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys, signToken, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
/** The owner sweeps the ledgers the suite writes, which `wms_api` may not delete. */
const owner = ownerUnderTest()

/** Noon on Monday 5 October 2026. */
const NOON = new Date("2026-10-05T12:00:00Z")
const TODAY = "2026-10-05"

describe("the portal's reads (#383)", { skip: database.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let keys: SigningKeys
  let app: ReturnType<typeof createApp>
  let a: Tenant
  let olivia: Call
  /** The tenant at Parkvej 18, its payer. */
  let ida: Call
  /** The owner of Parkvej 18, who pays for nothing there. */
  let ole: Call
  const ids = { ida: testId(), ole: testId(), parkvej: testId(), strandvej: testId(), glass: testId(), residual: testId(), type: testId(), product: testId(), agreement: testId(), subscription: testId(), glassBin: testId(), residualBin: testId(), goneBin: testId(), scheme: testId(), group: testId() }

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    app = createApp({ probe: pool, pool, verifier: keys.verifier, now: () => NOON })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    const { companyId } = a
    const projectId = a.projects.copenhagen.id
    const scope = { companyId, projectId }
    const logins = { ida: randomUUID(), ole: randomUUID() }
    await withCompany(pool.db, companyId, async (tx) => {
      await tx.insert(customer).values([
        { id: ids.ida, companyId, kind: "person", name: "Ida Jensen", billingAddress: "Parkvej 18\n2000 Frederiksberg", status: "active" },
        { id: ids.ole, companyId, kind: "person", name: "Ole Nabo", status: "active" },
      ])
      await tx.insert(portalAccount).values([
        { companyId, customerId: ids.ida, email: "ida@example.dk", authUserId: logins.ida },
        { companyId, customerId: ids.ole, email: "ole@example.dk", authUserId: logins.ole },
      ])
      await tx.insert(property).values([
        { id: ids.parkvej, ...scope, name: "Parkvej 18", address: "Parkvej 18, 2000 Frederiksberg", kind: "residential", status: "active" },
        { id: ids.strandvej, ...scope, name: "Strandvej 3", address: "Strandvej 3, 2900 Hellerup", kind: "residential", status: "active" },
      ])
      await tx.insert(propertyParty).values([
        { ...scope, propertyId: ids.parkvej, customerId: ids.ida, role: "tenant", validFrom: "2026-01-01" },
        { ...scope, propertyId: ids.parkvej, customerId: ids.ole, role: "owner", validFrom: "2026-01-01" },
        // Ida moved out of Strandvej in the spring; Ole owns it still.
        { ...scope, propertyId: ids.strandvej, customerId: ids.ida, role: "tenant", validFrom: "2025-01-01", validTo: "2026-04-01" },
        { ...scope, propertyId: ids.strandvej, customerId: ids.ole, role: "owner", validFrom: "2025-01-01" },
      ])
      await tx.insert(wasteFraction).values([
        { id: ids.glass, companyId, key: "glass", name: "Glass" },
        { id: ids.residual, companyId, key: "residual", name: "Residual" },
      ])
      await tx.insert(containerType).values({ id: ids.type, companyId, name: "240 L bin" })
      await tx.insert(product).values({ id: ids.product, ...scope, name: "Bin collection", kind: "container-collection", status: "active", unit: "pickup" })
      await tx.insert(agreement).values({ id: ids.agreement, ...scope, validFrom: "2026-01-01", number: "AGR-1", customerId: ids.ida, payerCustomerId: ids.ida, status: "active", billingCadence: "monthly", currency: "DKK" })
      await tx.insert(subscription).values({ id: ids.subscription, ...scope, validFrom: "2026-01-01", agreementId: ids.agreement, productId: ids.product, propertyId: ids.parkvej })
      await tx.insert(container).values(
        [ids.residualBin, ids.glassBin, ids.goneBin].map((id, index) => ({ id, ...scope, label: `BIN-${index + 1}`, containerTypeId: ids.type, ownership: "company" as const })),
      )
      await tx.insert(containerServicePlacement).values([
        { ...scope, validFrom: "2026-01-01", containerId: ids.residualBin, subscriptionId: ids.subscription, wasteFractionId: ids.residual },
        { ...scope, validFrom: "2026-02-01", containerId: ids.glassBin, subscriptionId: ids.subscription, wasteFractionId: ids.glass },
        // Taken away this morning: `validTo` is the first day out of force.
        { ...scope, validFrom: "2026-01-01", validTo: TODAY, containerId: ids.goneBin, subscriptionId: ids.subscription, wasteFractionId: ids.glass },
      ])
      await tx.insert(routeScheme).values({ id: ids.scheme, ...scope, validFrom: "2026-10-01", name: "Centrum", serviceType: "container-collection", frequency: "weekly", serviceDays: ["thursday"], holidayPolicy: "skip", status: "validated" })
      await tx.insert(collectionGroup).values({ id: ids.group, ...scope, routeSchemeId: ids.scheme, name: "Thursdays", position: 1, days: ["thursday"], stopSource: "manual" })
      await tx.insert(collectionGroupContainer).values({ ...scope, collectionGroupId: ids.group, containerId: ids.glassBin, position: 1 })
    })
    const portalAs =
      (login: string, customerId: string): Call =>
      async (path, { method = "GET", headers = {} } = {}) => {
        const token = await signToken(keys, { sub: login, appMetadata: { provider: "email", company_id: companyId, customer_id: customerId } })
        return app.request(path, { method, headers: { ...headers, authorization: `Bearer ${token}` } })
      }
    ida = portalAs(logins.ida, ids.ida)
    ole = portalAs(logins.ole, ids.ole)
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId, ownerPool)
    await pool?.close()
    await ownerPool?.close()
  })

  const read = async <T>(call: Call, path: string, schema: { parse: (value: unknown) => T }): Promise<T> => {
    const response = await call(path)
    assert.equal(response.status, 200, `${path}: ${JSON.stringify(await response.clone().json())}`)
    return schema.parse(await response.json())
  }
  const absent = async (call: Call, path: string, detail: string) => {
    const response = await call(path)
    assert.equal(response.status, 404, path)
    assert.equal((await readProblem(response)).detail, detail)
  }

  describe("a property's containers and collection days", () => {
    test("every party sees what stands at the address today, by label, one taken away left out", async () => {
      const expected = [
        { id: ids.residualBin, label: "BIN-1", type: "240 L bin", fraction: "Residual", placedOn: "2026-01-01" },
        { id: ids.glassBin, label: "BIN-2", type: "240 L bin", fraction: "Glass", placedOn: "2026-02-01" },
      ]
      for (const party of [ida, ole]) assert.deepEqual((await read(party, `/portal/properties/${ids.parkvej}/containers`, PortalContainers)).items, expected)
      assert.deepEqual((await read(ole, `/portal/properties/${ids.strandvej}/containers`, PortalContainers)).items, [], "nothing stands there")
    })

    test("the days ahead are the schemes', whether or not the project publishes a calendar; none where nothing is collected", async () => {
      const { from, to, days } = await read(ida, `/portal/properties/${ids.parkvej}/collection-days?weeks=2`, PortalCollectionDays)
      assert.deepEqual([from, to], [TODAY, "2026-10-18"])
      assert.deepEqual(
        days.map((day) => [day.date, day.fractions, day.status, day.note]),
        [
          ["2026-10-08", ["Glass"], "collected", null],
          ["2026-10-15", ["Glass"], "collected", null],
        ],
      )
      assert.deepEqual((await read(ole, `/portal/properties/${ids.strandvej}/collection-days`, PortalCollectionDays)).days, [])
      assert.equal((await ida(`/portal/properties/${ids.parkvej}/collection-days?weeks=27`)).status, 400)
    })

    test("a property the customer has left is one that does not exist, for each read (404)", async () => {
      for (const read of ["containers", "collection-days"]) await absent(ida, `/portal/properties/${ids.strandvej}/${read}`, `No property ${ids.strandvej} is yours to see`)
    })
  })

  describe("the customer's tickets", () => {
    const opened = async (values: Record<string, unknown>): Promise<Ticket> =>
      created(olivia, "/tickets", await olivia("/tickets", { method: "POST", body: { projectId: a.projects.copenhagen.id, subject: "Bin not emptied", description: "OFFICE-ONLY: the caller was upset.", kind: "missed-collection", ...values } }), Ticket)
    const comment = async (id: string, body: string, visibility: string) => assert.equal((await olivia(`/tickets/${id}/comments`, { method: "POST", body: { body, visibility } })).status, 201)

    test("are those naming them, newest first, with the office's words to them and none of its own", async () => {
      const first = await opened({ links: { customerId: ids.ida, propertyId: ids.parkvej } })
      const second = await opened({ subject: "New lid", kind: "container-defect", links: { customerId: ids.ida, propertyId: ids.strandvej } })
      const oles = await opened({ subject: "Ole's complaint", kind: "complaint", links: { customerId: ids.ole, propertyId: ids.parkvej } })
      const unnamed = await opened({ subject: "About the address", links: { propertyId: ids.parkvej } })
      await comment(first.id, "INTERNAL: check the camera", "internal")
      await comment(first.id, "We come back on Thursday.", "customer")
      await comment(first.id, "PROVIDER: was it you?", "service-provider")
      await comment(first.id, "It is emptied now.", "customer")
      assert.equal((await olivia(`/tickets/${first.id}/complete`, { method: "POST", body: { resolution: "answered", note: "CLOSING NOTE" } })).status, 200)

      const page = await read(ida, "/portal/tickets", Page(PortalTicket))
      assert.deepEqual(
        page.items.map((item) => [item.id, item.label, item.status, item.resolution, item.propertyId]),
        [
          [second.id, second.label, "open", null, null],
          [first.id, first.label, "completed", "answered", ids.parkvej],
        ],
        "a home they have left is not named",
      )
      const firstPage = await read(ida, "/portal/tickets?limit=1", Page(PortalTicket))
      assert.deepEqual(firstPage.items.map((item) => item.id), [second.id])
      const next = await read(ida, `/portal/tickets?limit=1&cursor=${firstPage.nextCursor}`, Page(PortalTicket))
      assert.deepEqual([next.items.map((item) => item.id), next.nextCursor], [[first.id], null])

      const response = await ida(`/portal/tickets/${first.id}`)
      const text = await response.text()
      for (const secret of ["OFFICE-ONLY", "INTERNAL", "PROVIDER", "CLOSING NOTE", a.users.olivia.id]) assert.ok(!text.includes(secret), `the answer carries no ${secret}`)
      assert.deepEqual(
        PortalTicketDetail.parse(JSON.parse(text)).messages.map((message) => message.body),
        ["We come back on Thursday.", "It is emptied now."],
      )
      for (const other of [oles, unnamed]) await absent(ida, `/portal/tickets/${other.id}`, `No ticket ${other.id} is yours to see`)
    })

    test("leave out the office's own work until the office writes to the customer on it", async () => {
      const task = await opened({ subject: "Call Ida back", kind: "internal-task", links: { customerId: ids.ida } })
      await comment(task.id, "Ring after four", "internal")
      await absent(ida, `/portal/tickets/${task.id}`, `No ticket ${task.id} is yours to see`)
      await comment(task.id, "We tried to call you today.", "customer")
      assert.deepEqual((await read(ida, `/portal/tickets/${task.id}`, PortalTicketDetail)).messages.map((message) => message.body), ["We tried to call you today."])
      assert.equal((await read(ida, "/portal/tickets", Page(PortalTicket))).items[0]?.id, task.id)
    })
  })

  describe("the customer's invoices", () => {
    test("are those they pay, newest first, with what is owed, and each opens as the office's own file; a co-party's are a 404", async () => {
      const ok = async (response: Response, status: number) => assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
      const projectId = a.projects.copenhagen.id
      assert.equal((await ida("/portal/invoices")).status, 200)
      await ok(await olivia(`/products/${ids.product}`, { method: "PATCH", body: { vatPercent: 25 } }), 200)
      await ok(await olivia("/billable-events", { method: "POST", body: { projectId, agreementId: ids.agreement, productId: ids.product, quantity: 1, serviceDate: TODAY, unitPriceMinor: 40_000, overrideReason: "Agreed by phone" } }), 201)
      const run = await created(olivia, "/billing-runs", await olivia("/billing-runs", { method: "POST", body: { projectId, periodFrom: TODAY, periodTo: TODAY } }), BillingRunDetail)
      const [invoiceId] = run.invoiceIds
      assert.ok(invoiceId, JSON.stringify(run.exclusions))
      const credited = await olivia(`/invoices/${invoiceId}/credit-notes`, { method: "POST", body: { reason: "duplicate", lines: "all", note: "Billed twice" } })
      await ok(credited, 201)
      const note = InvoiceDetail.parse(await credited.json())

      const { items } = await read(ida, "/portal/invoices", Page(PortalInvoice))
      assert.deepEqual(
        items.map((item) => [item.id, item.kind, item.grossMinor, item.outstandingMinor, item.paymentStatus, item.creditsInvoiceId]),
        [
          [note.id, "credit-note", -50_000, 0, null, invoiceId],
          [invoiceId, "invoice", 50_000, 0, "credited", null],
        ],
      )
      assert.deepEqual(Object.keys(items[0] ?? {}).sort(), Object.keys(PortalInvoice.shape).sort())

      const file = await ida(`/portal/invoices/${invoiceId}/document`)
      assert.equal(file.status, 200)
      assert.equal(file.headers.get("content-type"), "application/pdf")
      const office = await olivia(`/invoices/${invoiceId}/document`)
      const etag = office.headers.get("etag") ?? ""
      assert.equal(file.headers.get("etag"), etag, "the office's own file")
      assert.deepEqual(new Uint8Array(await file.arrayBuffer()), new Uint8Array(await office.arrayBuffer()))
      assert.equal((await ida(`/portal/invoices/${invoiceId}/document`, { headers: { "If-None-Match": etag } })).status, 304)

      assert.deepEqual((await read(ole, "/portal/invoices", Page(PortalInvoice))).items, [])
      await absent(ole, `/portal/invoices/${invoiceId}/document`, `No invoice ${invoiceId} is yours to see`)
    })
  })

  test("the portal's door stands before each: an office token is refused (403) and no token is a 401", async () => {
    for (const path of [`/portal/properties/${ids.parkvej}/containers`, `/portal/properties/${ids.parkvej}/collection-days`, "/portal/tickets", `/portal/tickets/${testId()}`, "/portal/invoices", `/portal/invoices/${testId()}/document`]) {
      assert.equal((await olivia(path)).status, 403, path)
      assert.equal((await app.request(path)).status, 401, path)
    }
  })
})
