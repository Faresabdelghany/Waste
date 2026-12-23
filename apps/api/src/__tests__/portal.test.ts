// The citizen portal's sign-in and fence (#291 C20, #382) against a real
// database: the office invites a Customer's Portal Account, the portal's door
// resolves a portal token to it, and every portal read is fenced by the
// Property's parties. The security claims of the slice, each a test: an
// office route called with a portal token is refused; a portal read of
// another Customer's Property is refused, as is one whose party has ended;
// an office token at the portal's door is refused; a token whose claims
// disagree with its account's row is refused; a deactivated account is
// refused on its next request; and a Login bound to a Portal Account is
// never also a User Account.
//
// A token is signed as the hook would sign it (tokens.ts): the company and,
// for a portal token, the Customer in `app_metadata`. The binding the hook
// makes on first sign-in is written here as the API role would see it, since
// the hook itself is the db package's test (access-token-hook.test.ts).
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"

import { Customer, Property } from "@waste/contracts/customers"
import { PortalAccount, PortalAccounts, PortalMe, PortalProperty } from "@waste/contracts/portal"
import { Page } from "@waste/contracts/pagination"
import { createDb, type Database } from "@waste/db/client"
import { userAccount } from "@waste/db/schema/access"
import { portalAccount } from "@waste/db/schema/portal"
import { withCompany } from "@waste/db/tenant"
import { NO_ACTIVE_ACCOUNT } from "@waste/domain/access/accounts"
import { ADDRESS_IS_AN_OFFICE_LOGIN, CUSTOMER_NOT_ACTIVE_FOR_PORTAL, NO_PORTAL_ACCOUNT, PORTAL_LOGIN_ON_OFFICE_ROUTE } from "@waste/domain/access/portal"
import { eq } from "drizzle-orm"

import { createApp } from "../app"
import { callingAs, type Call } from "./calls"
import { created } from "./created"
import { databaseUnderTest } from "./database"
import { readProblem } from "./read-problem"
import { dropTenant, grantRole, seedTenant, type Tenant } from "./tenant"
import { signingKeys, signToken, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
const PortalPropertyPage = Page(PortalProperty)

describe("the citizen portal's sign-in and fence", { skip: database.skip }, () => {
  let pool: Database
  let keys: SigningKeys
  let app: ReturnType<typeof createApp>
  let a: Tenant
  let b: Tenant
  let olivia: Call
  /** A custom role with `view` on the portal's office module and nothing else. */
  let viewer: Call
  let ida: Customer
  let neighbour: Customer
  let theirs: Customer
  let parkvej: Property
  let strandvej: Property
  let theirProperty: Property
  /** Ida's Portal Account, bound to a Login of its own. */
  let idaAccount: PortalAccount
  const idaLogin = randomUUID()
  let neighbourAccount: PortalAccount
  const neighbourLogin = randomUUID()

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    await grantRole(pool, a.companyId, a.roles.viewer.id, [{ moduleKey: "customers.citizen-portal", actions: ["view"] }])
    app = createApp({ probe: pool, pool, verifier: keys.verifier })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    viewer = callingAs(app, keys, a.users.viewer, a.companyId)
    const other = callingAs(app, keys, b.users.olivia, b.companyId)
    const customerOf = async (call: Call, name: string) => created(call, "/customers", await call("/customers", { method: "POST", body: { kind: "person", name } }), Customer)
    ida = await customerOf(olivia, "Ida Jensen")
    neighbour = await customerOf(olivia, "Ole Nabo")
    theirs = await customerOf(other, "Someone Else")
    const propertyOf = async (call: Call, projectId: string, name: string, parties: unknown[]) =>
      created(call, "/properties", await call("/properties", { method: "POST", body: { projectId, name, address: `${name}, 2000 Frederiksberg`, kind: "residential", parties } }), Property)
    parkvej = await propertyOf(olivia, a.projects.copenhagen.id, "Parkvej 18", [
      { customerId: ida.id, role: "owner" },
      { customerId: ida.id, role: "payer" },
    ])
    strandvej = await propertyOf(olivia, a.projects.harbor.id, "Strandvej 3", [{ customerId: neighbour.id, role: "owner" }])
    theirProperty = await propertyOf(other, b.projects.copenhagen.id, "Their Street 1", [{ customerId: theirs.id, role: "owner" }])
    idaAccount = await invite(ida.id, "Ida.Jensen@Example.DK")
    neighbourAccount = await invite(neighbour.id, "ole.nabo@example.dk")
    await bind(a.companyId, idaAccount.id, idaLogin)
    await bind(a.companyId, neighbourAccount.id, neighbourLogin)
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId)
    if (b) await dropTenant(pool, b.companyId)
    await pool?.close()
  })

  const invite = async (customerId: string, email: string): Promise<PortalAccount> =>
    created(olivia, "/portal-accounts", await olivia(`/customers/${customerId}/portal-accounts`, { method: "POST", body: { email } }), PortalAccount)

  /** What the hook does on first sign-in: the Login bound to the invitation. */
  const bind = (companyId: string, accountId: string, login: string) =>
    withCompany(pool.db, companyId, (tx) => tx.update(portalAccount).set({ authUserId: login }).where(eq(portalAccount.id, accountId)))

  /** Calls with a token as the hook signs one for a portal Login: its company and its Customer. */
  const portalAs =
    (login: string, companyId: string, customerId: string): Call =>
    async (path, { method = "GET" } = {}) => {
      const token = await signToken(keys, { sub: login, appMetadata: { provider: "email", company_id: companyId, customer_id: customerId } })
      return app.request(path, { method, headers: { authorization: `Bearer ${token}` } })
    }

  const refused = async (response: Response, status: number, kind?: typeof NO_ACTIVE_ACCOUNT) => {
    assert.equal(response.status, status, JSON.stringify(await response.clone().json()))
    return await readProblem(response, kind)
  }

  describe("the office's invitation", () => {
    test("writes an invited account under the customer, the address lowercased, listed under the customer", async () => {
      assert.equal(idaAccount.customerId, ida.id)
      assert.equal(idaAccount.email, "ida.jensen@example.dk")
      assert.equal(idaAccount.status, "invited")
      const response = await viewer(`/customers/${ida.id}/portal-accounts`)
      assert.equal(response.status, 200)
      const { items } = PortalAccounts.parse(await response.json())
      assert.deepEqual(
        items.map((item) => [item.id, item.status]),
        [[idaAccount.id, "active"]],
        "bound since, so active",
      )
    })

    test("refuses an address another portal account of the company holds, one the office signs in with, and an inactive customer (409)", async () => {
      const taken = await refused(await olivia(`/customers/${neighbour.id}/portal-accounts`, { method: "POST", body: { email: "IDA.JENSEN@example.dk" } }), 409)
      assert.match(taken.detail ?? "", /already a portal account's/)
      const office = await refused(await olivia(`/customers/${neighbour.id}/portal-accounts`, { method: "POST", body: { email: a.users.lars.email } }), 409)
      assert.equal(office.detail, ADDRESS_IS_AN_OFFICE_LOGIN)
      const gone = await created(olivia, "/customers", await olivia("/customers", { method: "POST", body: { kind: "person", name: "Moved Away", status: "inactive" } }), Customer)
      const inactive = await refused(await olivia(`/customers/${gone.id}/portal-accounts`, { method: "POST", body: { email: "moved.away@example.dk" } }), 409)
      assert.equal(inactive.detail, CUSTOMER_NOT_ACTIVE_FOR_PORTAL)
    })

    test("is granted under customers.citizen-portal: view reads, and a write needs edit (403); another company's customer is a 404", async () => {
      await refused(await viewer(`/customers/${ida.id}/portal-accounts`, { method: "POST", body: { email: "x@example.dk" } }), 403)
      await refused(await olivia(`/customers/${theirs.id}/portal-accounts`), 404)
      await refused(await olivia(`/customers/${theirs.id}/portal-accounts`, { method: "POST", body: { email: "y@example.dk" } }), 404)
    })
  })

  describe("the portal's door", () => {
    test("`/portal/me` answers the account, its customer and its company", async () => {
      const response = await portalAs(idaLogin, a.companyId, ida.id)("/portal/me")
      assert.equal(response.status, 200)
      assert.deepEqual(PortalMe.parse(await response.json()), {
        account: { id: idaAccount.id, email: "ida.jensen@example.dk" },
        customer: { id: ida.id, kind: "person", name: "Ida Jensen" },
        company: { id: a.companyId, name: a.name },
      })
    })

    test("an office route called with a portal token is refused (403, not the account's refusal), whatever the route", async () => {
      const ida_ = portalAs(idaLogin, a.companyId, ida.id)
      for (const path of ["/me", "/properties", `/properties/${parkvej.id}`, `/customers/${ida.id}`, `/customers/${ida.id}/portal-accounts`]) {
        const problem = await refused(await ida_(path), 403)
        assert.equal(problem.detail, PORTAL_LOGIN_ON_OFFICE_ROUTE, path)
      }
    })

    test("an office token at the portal's door is refused as no portal account (403)", async () => {
      for (const path of ["/portal/me", "/portal/properties", `/portal/properties/${parkvej.id}`]) {
        const problem = await refused(await olivia(path), 403, NO_ACTIVE_ACCOUNT)
        assert.equal(problem.detail, NO_PORTAL_ACCOUNT, path)
      }
    })

    test("a token whose claims disagree with the account's row is refused: another customer, another company, an unbound login", async () => {
      await refused(await portalAs(idaLogin, a.companyId, neighbour.id)("/portal/me"), 403, NO_ACTIVE_ACCOUNT)
      await refused(await portalAs(idaLogin, b.companyId, ida.id)("/portal/me"), 403, NO_ACTIVE_ACCOUNT)
      await refused(await portalAs(randomUUID(), a.companyId, ida.id)("/portal/me"), 403, NO_ACTIVE_ACCOUNT)
      await refused(await portalAs("not-a-uuid", a.companyId, ida.id)("/portal/me"), 403, NO_ACTIVE_ACCOUNT)
      await refused(await app.request("/portal/me"), 401)
    })

    test("a deactivated account is refused on its next request, and reactivated it is let in again", async () => {
      const ole = portalAs(neighbourLogin, a.companyId, neighbour.id)
      assert.equal((await ole("/portal/me")).status, 200)
      const off = await olivia(`/portal-accounts/${neighbourAccount.id}/deactivate`, { method: "POST" })
      assert.equal(off.status, 200)
      assert.equal(PortalAccount.parse(await off.json()).status, "deactivated")
      await refused(await ole("/portal/me"), 403, NO_ACTIVE_ACCOUNT)
      const on = await olivia(`/portal-accounts/${neighbourAccount.id}/reactivate`, { method: "POST" })
      assert.equal(PortalAccount.parse(await on.json()).status, "active")
      assert.equal((await ole("/portal/me")).status, 200)
    })
  })

  describe("the fence: the Property's parties", () => {
    test("the portal lists the Properties the customer is a party to today, each once with its roles, and no other", async () => {
      const response = await portalAs(idaLogin, a.companyId, ida.id)("/portal/properties")
      assert.equal(response.status, 200)
      const page = PortalPropertyPage.parse(await response.json())
      assert.deepEqual(page.items, [{ id: parkvej.id, projectId: a.projects.copenhagen.id, name: "Parkvej 18", address: "Parkvej 18, 2000 Frederiksberg", roles: ["owner", "payer"] }])
      assert.equal(page.nextCursor, null)
    })

    test("a portal read of another customer's property is refused as one that does not exist (404): the same company's, another company's, none", async () => {
      const ida_ = portalAs(idaLogin, a.companyId, ida.id)
      assert.equal((await ida_(`/portal/properties/${parkvej.id}`)).status, 200)
      const neighbours = await refused(await ida_(`/portal/properties/${strandvej.id}`), 404)
      const foreign = await refused(await ida_(`/portal/properties/${theirProperty.id}`), 404)
      assert.equal(neighbours.detail, `No property ${strandvej.id} is yours to see`)
      assert.equal(foreign.detail, `No property ${theirProperty.id} is yours to see`)
    })

    test("a party ended is no longer the customer's way to the property", async () => {
      const ole = portalAs(neighbourLogin, a.companyId, neighbour.id)
      assert.equal((await ole(`/portal/properties/${strandvej.id}`)).status, 200)
      const ended = await olivia(`/properties/${strandvej.id}/parties`, { method: "PUT", body: { parties: [] } })
      assert.equal(ended.status, 200)
      await refused(await ole(`/portal/properties/${strandvej.id}`), 404)
      assert.deepEqual(PortalPropertyPage.parse(await (await ole("/portal/properties")).json()).items, [])
    })
  })

  test("a Login bound to a Portal Account is never also a User Account: the database refuses the binding (23505)", async () => {
    await assert.rejects(
      withCompany(pool.db, a.companyId, (tx) => tx.update(userAccount).set({ authUserId: idaLogin }).where(eq(userAccount.id, a.users.invited.id))),
      (error: unknown) => {
        const cause = (error as { cause?: { code?: string; constraint_name?: string } }).cause ?? (error as { code?: string; constraint_name?: string })
        assert.equal(cause.code, "23505")
        assert.equal(cause.constraint_name, "login_is_one_kind")
        return true
      },
    )
  })
})
