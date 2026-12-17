// Finance & invoicing under `configure.finance` (auth/finance.ts): a role
// with the finance grant and not `configure.organization` or
// `configure.templates` — the Finance Specialist's shape — reads the company,
// the projects it works in and their billing templates, and changes the
// invoice identity and the payment terms and nothing else; the administrator
// is untouched, and a role with neither grant is refused as before.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { MessageTemplate } from "@waste/contracts/messaging"
import { Company, Project } from "@waste/contracts/organisation"
import { Page } from "@waste/contracts/pagination"
import { createDb, type Database } from "@waste/db/client"

import { createApp } from "../app"
import { callingAs, type Call } from "./calls"
import { databaseUnderTest } from "./database"
import { readProblem } from "./read-problem"
import { dropTenant, grantRole, seedTenant, type Tenant } from "./tenant"
import { signingKeys, type SigningKeys } from "./tokens"

const database = databaseUnderTest()
const ProjectPage = Page(Project)
const TemplatePage = Page(MessageTemplate)

describe("the finance settings under configure.finance", { skip: database.skip }, () => {
  let pool: Database
  let keys: SigningKeys
  let a: Tenant
  let app: ReturnType<typeof createApp>
  /** Company Administrator: every grant. */
  let olivia: Call
  /** The viewer's custom role, given `configure.finance` view and edit; it works in Copenhagen Central alone. */
  let finance: Call
  /** Service Provider Manager: neither grant. */
  let lars: Call

  before(async () => {
    pool = createDb(database.url, { max: 4 })
    keys = await signingKeys()
    a = await seedTenant(pool)
    await grantRole(pool, a.companyId, a.roles.viewer.id, [{ moduleKey: "configure.finance", actions: ["view", "edit"] }])
    app = createApp({ probe: pool, pool, verifier: keys.verifier })
    olivia = callingAs(app, keys, a.users.olivia, a.companyId)
    finance = callingAs(app, keys, a.users.viewer, a.companyId)
    lars = callingAs(app, keys, a.users.lars, a.companyId)
  })
  after(async () => {
    if (a) await dropTenant(pool, a.companyId)
    await pool?.close()
  })

  test("reads the company, and the projects it works in and no other", async () => {
    const company = Company.parse(await (await finance("/company")).json())
    assert.equal(company.id, a.companyId)
    const page = ProjectPage.parse(await (await finance("/projects")).json())
    assert.deepEqual(page.items.map((project) => project.id), [a.projects.copenhagen.id])
    assert.equal((await finance(`/projects/${a.projects.copenhagen.id}`)).status, 200)
    assert.equal((await finance(`/projects/${a.projects.harbor.id}`)).status, 404, "a project it does not work in is not there")
    const all = ProjectPage.parse(await (await olivia("/projects")).json())
    assert.equal(all.items.length, 3, "the administrator still reads every project")
  })

  test("changes the invoice identity and the payment terms, and nothing else of either", async () => {
    const identity = await finance("/company", { method: "PATCH", body: { vatNumber: "DK12345678", postalAddress: "Havnegade 4\n2100 København Ø" } })
    assert.equal(identity.status, 200)
    assert.equal(Company.parse(await identity.json()).vatNumber, "DK12345678")
    const renamed = await finance("/company", { method: "PATCH", body: { vatNumber: "DK12345678", name: "Renamed" } })
    assert.equal(renamed.status, 403)
    assert.match((await readProblem(renamed)).detail ?? "", /not name/)

    const terms = await finance(`/projects/${a.projects.copenhagen.id}`, { method: "PATCH", body: { paymentTermsDays: 14, holdForReview: true } })
    assert.equal(terms.status, 200)
    const project = Project.parse(await terms.json())
    assert.equal(project.paymentTermsDays, 14)
    assert.equal(project.holdForReview, true)
    assert.equal((await finance(`/projects/${a.projects.copenhagen.id}`, { method: "PATCH", body: { publicSlug: "kystbyen" } })).status, 403)
    assert.equal((await finance(`/projects/${a.projects.harbor.id}`, { method: "PATCH", body: { paymentTermsDays: 14 } })).status, 404)
    // The administrator's own grant still opens every field.
    assert.equal((await olivia(`/projects/${a.projects.harbor.id}`, { method: "PATCH", body: { name: "Harbor Commercial II" } })).status, 200)
  })

  test("reads the billing templates a payment reminder may name, and no service template", async () => {
    const write = (body: object) => olivia("/message-templates", { method: "POST", body: { projectId: a.projects.copenhagen.id, channel: "sms", ...body } })
    assert.equal((await write({ name: "Reminder", purpose: "billing", body: "{{recipientName}}: your invoice is overdue" })).status, 201)
    assert.equal((await write({ name: "Collection moved", purpose: "service", body: "{{recipientName}}: your collection moves" })).status, 201)
    const page = TemplatePage.parse(await (await finance(`/message-templates?projectId=${a.projects.copenhagen.id}`)).json())
    assert.deepEqual(page.items.map((template) => template.name), ["Reminder"])
    const all = TemplatePage.parse(await (await olivia(`/message-templates?projectId=${a.projects.copenhagen.id}`)).json())
    assert.equal(all.items.length, 2, "the administrator reads both")
  })

  test("refuses a role with neither grant, naming the organisation's", async () => {
    for (const path of ["/company", "/projects", "/message-templates"]) {
      const response = await lars(path)
      assert.equal(response.status, 403, path)
      assert.match((await readProblem(response)).detail ?? "", path === "/message-templates" ? /configure\.templates/ : /configure\.organization/)
    }
  })
})
