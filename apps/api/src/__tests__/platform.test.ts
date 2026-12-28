// A Platform Operator's surface (ADR-0015): who passes its door, that the
// database refuses the same callers on its own, and what an operator does in
// a Company other than their own.
import assert from "node:assert/strict"
import { randomInt, randomUUID } from "node:crypto"
import { after, before, describe, test } from "node:test"

import { Project } from "@waste/contracts/organisation"
import { PlatformCompany, PlatformCompanyCreated } from "@waste/contracts/platform"
import { createDb, type Database } from "@waste/db/client"
import { setPlatformOperator } from "@waste/db/commands/platform-operators"
import { platformOperator, role, roleGrant, userAccount } from "@waste/db/schema/access"
import { auditEvent } from "@waste/db/schema/audit"
import { company, project } from "@waste/db/schema/organisation"
import { ticketType } from "@waste/db/schema/resolution"
import { decommissionReason } from "@waste/db/schema/stock"
import { actAs, withCompany } from "@waste/db/tenant"
import { and, eq, sql } from "drizzle-orm"

import { createApp } from "../app"
import { NOT_AN_OPERATOR } from "../auth/operator"
import { HAS_LOGIN, InvitationFailed, NO_INVITER, type LoginInviter } from "../login-invitations"
import { callingAs, type Call } from "./calls"
import { databaseUnderTest, ownerUnderTest } from "./database"
import { readProblem } from "./read-problem"
import { dropTenant, seedTenant, testId, type Tenant } from "./tenant"
import { signingKeys } from "./tokens"

const database = databaseUnderTest()
const owned = ownerUnderTest()

const body = (over: { registrationNumber?: string; email?: string } = {}) => ({
  name: "Fjordby Affald",
  legalName: "Fjordby Affald A/S",
  registrationNumber: over.registrationNumber ?? `T${randomInt(1e12)}`,
  country: "DK",
  language: "da",
  project: { name: "Fjordby Kommune", kind: "Municipality", language: "da", currency: "DKK", timezone: "Europe/Copenhagen" },
  administrator: { fullName: "Ida Holm", email: over.email ?? `Ida.${randomUUID()}@fjordby.example` },
})
const another = (name: string) => ({ name, kind: "Contract", language: "da", currency: "DKK", timezone: "Europe/Copenhagen" })

describe("a platform operator", { skip: database.skip || owned.skip }, () => {
  let pool: Database
  let owner: Database
  let a: Tenant
  let b: Tenant
  let operator: Call
  let administrator: Call
  /** The operator on an app that holds the key: its inviter is this script, which notes what it was asked. */
  let inviting: Call
  const asked: string[] = []
  let answers: { send: () => Promise<"sent" | "has-login">; link: () => Promise<{ tokenHash: string } | "has-login"> }
  const inviter: LoginInviter = {
    send: (email) => (asked.push(`send ${email}`), answers.send()),
    link: (email) => (asked.push(`link ${email}`), answers.link()),
  }
  const made: string[] = []

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    owner = createDb(owned.url, { max: 2 })
    const keys = await signingKeys()
    a = await seedTenant(pool)
    b = await seedTenant(pool)
    const app = createApp({ probe: pool, pool, verifier: keys.verifier })
    operator = callingAs(app, keys, a.users.olivia, a.companyId)
    administrator = callingAs(app, keys, b.users.olivia, b.companyId)
    inviting = callingAs(createApp({ probe: pool, pool, verifier: keys.verifier, invitations: inviter, log: () => undefined }), keys, a.users.olivia, a.companyId)
    assert.equal((await setPlatformOperator(owner.db, a.users.olivia.email, true)).changed, true)
  })
  after(async () => {
    if (owner) {
      for (const id of made) {
        for (const table of [userAccount, roleGrant, role, decommissionReason, ticketType, project, auditEvent]) await owner.db.delete(table).where(eq(table.companyId, id))
        await owner.db.delete(company).where(eq(company.id, id))
      }
      if (a) await owner.db.delete(platformOperator).where(eq(platformOperator.companyId, a.companyId))
    }
    if (a) await dropTenant(pool, a.companyId)
    if (b) await dropTenant(pool, b.companyId)
    await pool?.close()
    await owner?.close()
  })

  const add = async (values = body()) => {
    const response = await operator("/platform/companies", { method: "POST", body: values })
    assert.equal(response.status, 201, await response.clone().text())
    const company = PlatformCompany.parse(await response.json())
    made.push(company.id)
    assert.equal(response.headers.get("location"), `/platform/companies/${company.id}`)
    return company
  }

  test("is told so by /me, and a company's own administrator is not one", async () => {
    const said = async (call: Call) => ((await (await call("/me")).json()) as { user: { platformOperator: boolean } }).user.platformOperator
    assert.deepEqual([await said(operator), await said(administrator)], [true, false])
  })

  test("alone passes the door: a Company Administrator is refused every route, whoever's company it names", async () => {
    const calls: [string, string, unknown?][] = [
      ["GET", "/platform/companies"],
      ["POST", "/platform/companies", body()],
      ["GET", `/platform/companies/${b.companyId}`],
      ["PATCH", `/platform/companies/${b.companyId}`, { name: "Mine" }],
      ["POST", `/platform/companies/${b.companyId}/invitation`],
      ["POST", `/platform/companies/${b.companyId}/invitation-link`],
      ["GET", `/platform/companies/${a.companyId}/projects`],
      ["POST", `/platform/companies/${a.companyId}/projects`, another("Theirs")],
      ["GET", `/platform/companies/${a.companyId}/projects/${randomUUID()}`],
      ["PATCH", `/platform/companies/${a.companyId}/projects/${randomUUID()}`, { name: "Theirs" }],
    ]
    for (const [method, path, sent] of calls) {
      const response = await administrator(path, { method, body: sent })
      assert.equal(response.status, 403, `${method} ${path}`)
      assert.equal((await readProblem(response)).detail, NOT_AN_OPERATOR)
    }
  })

  test("is held by the database too: its functions answer nobody else, and the API's role cannot mark an operator", async () => {
    const asked = (companyId: string, accountId: string) =>
      withCompany(pool.db, companyId, async (tx) => {
        await actAs(tx, { userAccountId: accountId, reason: null })
        const [row] = await tx.execute<{ companies: number; open: boolean | null }>(sql`select (select count(*)::int from wms.platform_companies()) as companies, wms.platform_invitation_open('x@y.example') as open`)
        return row
      })
    assert.deepEqual({ ...(await asked(b.companyId, b.users.olivia.id)) }, { companies: 0, open: null })
    assert.deepEqual({ ...(await asked(b.companyId, a.users.olivia.id)) }, { companies: 0, open: null }, "an operator's account under another company's fence")
    assert.ok((await asked(a.companyId, a.users.olivia.id)).companies >= 2)
    await assert.rejects(withCompany(pool.db, b.companyId, (tx) => tx.insert(platformOperator).values({ companyId: b.companyId, userAccountId: b.users.olivia.id })), (error: Error) =>
      /permission denied/.test(String((error.cause as Error | undefined)?.message ?? error.message)),
    )
  })

  test("adds a company with its first project and its administrator invited, and finds it in the list", async () => {
    const values = body()
    const company = await add(values)
    assert.deepEqual(
      [company.name, company.status, company.projectCount, company.primaryAdministrator],
      ["Fjordby Affald", "onboarding", 1, { fullName: "Ida Holm", email: values.administrator.email.toLowerCase(), status: "invited" }],
    )
    const seen: string[] = []
    let cursor: string | null = null
    do {
      const page = (await (await operator(`/platform/companies?limit=2${cursor === null ? "" : `&cursor=${cursor}`}`)).json()) as { items: { id: string }[]; nextCursor: string | null }
      seen.push(...page.items.map((item) => item.id))
      cursor = page.nextCursor
    } while (cursor !== null)
    assert.equal(new Set(seen).size, seen.length)
    for (const id of [a.companyId, b.companyId, company.id]) assert.ok(seen.includes(id), id)
  })

  test("adds a company with no project, whose first one is then added inside it", async () => {
    const { project: _first, ...values } = body()
    const response = await operator("/platform/companies", { method: "POST", body: values })
    assert.equal(response.status, 201, await response.clone().text())
    const company = PlatformCompany.parse(await response.json())
    made.push(company.id)
    assert.deepEqual([company.language, company.projectCount, company.primaryAdministrator?.status], ["da", 0, "invited"])
    const projects = `/platform/companies/${company.id}/projects`
    assert.deepEqual(((await (await operator(projects)).json()) as { items: unknown[] }).items, [])
    assert.equal((await operator(projects, { method: "POST", body: another("Havnen") })).status, 201)
    assert.equal(PlatformCompany.parse(await (await operator(`/platform/companies/${company.id}`)).json()).projectCount, 1)
  })

  test("is refused a registration already taken and an address already invited, nothing written", async () => {
    const values = body()
    await add(values)
    const taken = await operator("/platform/companies", { method: "POST", body: body({ registrationNumber: values.registrationNumber }) })
    assert.equal(taken.status, 409)
    assert.match((await readProblem(taken)).detail ?? "", /is registered as/)
    const other = body({ email: values.administrator.email })
    const invited = await operator("/platform/companies", { method: "POST", body: other })
    assert.equal(invited.status, 409)
    assert.match((await readProblem(invited)).detail ?? "", /open invitation/)
    assert.equal((await owner.db.select().from(company).where(eq(company.registrationNumber, other.registrationNumber))).length, 0)
  })

  test("changes a company's identity and adds and changes a project inside it, under the company's own rules, recorded as the operator's", async () => {
    const { id } = await add()
    const renamed = await operator(`/platform/companies/${id}`, { method: "PATCH", body: { name: "Fjordby Genbrug", language: "nb" } })
    assert.equal(renamed.status, 200)
    const { name, language } = PlatformCompany.parse(await renamed.json())
    assert.deepEqual([name, language], ["Fjordby Genbrug", "nb"])
    const running = await operator(`/platform/companies/${id}`, { method: "PATCH", body: { status: "active" } })
    assert.equal(PlatformCompany.parse(await running.json()).status, "active")
    const back = await operator(`/platform/companies/${id}`, { method: "PATCH", body: { status: "onboarding" } })
    assert.equal(PlatformCompany.parse(await back.json()).status, "onboarding")
    assert.equal((await operator(`/platform/companies/${id}`, { method: "PATCH", body: { status: "closed" } })).status, 400, "a status outside the list")

    const projects = `/platform/companies/${id}/projects`
    const response = await operator(projects, { method: "POST", body: another("Havnen") })
    assert.equal(response.status, 201)
    const harbour = Project.parse(await response.json())
    assert.equal(response.headers.get("location"), `${projects}/${harbour.id}`)
    assert.equal((await operator(projects, { method: "POST", body: another("Havnen") })).status, 409, "a name is one project's inside a company")
    const patched = await operator(`${projects}/${harbour.id}`, { method: "PATCH", body: { kind: "Region" } })
    assert.equal(Project.parse(await patched.json()).kind, "Region")
    assert.equal(Project.parse(await (await operator(`${projects}/${harbour.id}`)).json()).kind, "Region")
    const listed = (await (await operator(projects)).json()) as { items: { name: string }[] }
    assert.deepEqual(listed.items.map((item) => item.name), ["Fjordby Kommune", "Havnen"])

    const [event] = await owner.db.select().from(auditEvent).where(and(eq(auditEvent.companyId, id), eq(auditEvent.rowId, harbour.id))).limit(1)
    assert.equal(event?.actorUserAccountId, a.users.olivia.id)
    assert.equal((await operator(`/platform/companies/${b.companyId}/projects/${harbour.id}`)).status, 404, "a project is read in its own company alone")
    assert.equal((await operator(`/platform/companies/${testId()}/projects`)).status, 404)
    assert.equal((await operator(`/platform/companies/${testId()}/projects`, { method: "POST", body: another("Nowhere") })).status, 404)
  })

  test("without the deployment's key adds the company all the same, and each invitation action says why it is unavailable", async () => {
    const response = await operator("/platform/companies", { method: "POST", body: body() })
    assert.equal(response.status, 201, await response.clone().text())
    const company = PlatformCompanyCreated.parse(await response.json())
    made.push(company.id)
    assert.deepEqual([company.primaryAdministrator?.status, company.invitation], ["invited", { sent: false, reason: NO_INVITER }])
    for (const action of ["invitation", "invitation-link"]) {
      const refused = await operator(`/platform/companies/${company.id}/${action}`, { method: "POST" })
      assert.equal(refused.status, 503, action)
      assert.equal((await readProblem(refused)).detail, NO_INVITER)
    }
  })

  test("e-mails the administrator an invitation once the company is written, and keeps the company when the mail does not go", async () => {
    const add = async (values = body()) => {
      const response = await inviting("/platform/companies", { method: "POST", body: values })
      assert.equal(response.status, 201, await response.clone().text())
      const company = PlatformCompanyCreated.parse(await response.json())
      made.push(company.id)
      return company
    }
    const stands = async (id: string) => (await owner.db.select({ id: company.id }).from(company).where(eq(company.id, id))).length

    // The mail is asked for only after the company is there to read: the script looks for it as it is called.
    const values = body()
    let written: number | undefined
    answers = {
      send: async () => {
        written = (await owner.db.select({ id: company.id }).from(company).where(eq(company.registrationNumber, values.registrationNumber))).length
        return "sent"
      },
      link: () => Promise.reject(new Error("not asked")),
    }
    asked.length = 0
    const sent = await add(values)
    assert.deepEqual([sent.invitation, asked, written], [{ sent: true, reason: null }, [`send ${values.administrator.email.toLowerCase()}`], 1])

    answers.send = () => Promise.reject(new InvitationFailed("The identity provider answered 500 while sending the invitation: Error sending invite email"))
    const unsent = await add()
    assert.deepEqual(unsent.invitation, { sent: false, reason: "The identity provider answered 500 while sending the invitation: Error sending invite email" })
    assert.equal(await stands(unsent.id), 1)

    answers.send = () => Promise.resolve("has-login")
    assert.deepEqual((await add()).invitation, { sent: false, reason: HAS_LOGIN })

    // A refused company asks for no mail.
    asked.length = 0
    assert.equal((await inviting("/platform/companies", { method: "POST", body: body({ registrationNumber: values.registrationNumber }) })).status, 409)
    assert.deepEqual(asked, [])
  })

  test("sends the invitation again and makes its link while the administrator has not signed in, and says what stops either", async () => {
    answers = { send: () => Promise.resolve("sent"), link: () => Promise.resolve({ tokenHash: "hashed-token" }) }
    const response = await inviting("/platform/companies", { method: "POST", body: body() })
    const invited = PlatformCompanyCreated.parse(await response.json())
    made.push(invited.id)
    const address = invited.primaryAdministrator?.email
    asked.length = 0

    const again = await inviting(`/platform/companies/${invited.id}/invitation`, { method: "POST" })
    assert.deepEqual([again.status, await again.json()], [200, { sent: true, reason: null }])
    const link = await inviting(`/platform/companies/${invited.id}/invitation-link`, { method: "POST" })
    assert.deepEqual([link.status, await link.json()], [200, { tokenHash: "hashed-token" }])
    assert.deepEqual(asked, [`send ${address}`, `link ${address}`])

    answers = { send: () => Promise.reject(new InvitationFailed("The identity provider answered 429 while sending the invitation: email rate limit exceeded")), link: () => Promise.resolve("has-login") }
    const limited = await inviting(`/platform/companies/${invited.id}/invitation`, { method: "POST" })
    assert.equal(limited.status, 502)
    assert.match((await readProblem(limited)).detail ?? "", /email rate limit exceeded/)
    const held = await inviting(`/platform/companies/${invited.id}/invitation-link`, { method: "POST" })
    assert.equal(held.status, 409)
    assert.equal((await readProblem(held)).detail, HAS_LOGIN)

    // An administrator a Login is bound to has nothing to be invited to, and Auth is not asked.
    asked.length = 0
    for (const action of ["invitation", "invitation-link"]) {
      const active = await inviting(`/platform/companies/${b.companyId}/${action}`, { method: "POST" })
      assert.equal(active.status, 409, action)
      assert.match((await readProblem(active)).detail ?? "", /has signed in already/)
      assert.equal((await inviting(`/platform/companies/${testId()}/${action}`, { method: "POST" })).status, 404, action)
    }
    assert.deepEqual(asked, [])
  })

  test("is refused from the next request once the mark is taken away", async () => {
    await setPlatformOperator(owner.db, a.users.olivia.email, false)
    assert.equal((await operator("/platform/companies")).status, 403)
    await setPlatformOperator(owner.db, a.users.olivia.email, true)
    await assert.rejects(setPlatformOperator(owner.db, `nobody.${randomUUID()}@fjordby.example`, true), /No active account/)
  })
})
