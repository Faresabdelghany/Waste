// The routing calls (#173) against a scripted `fetch`: each asks the path
// and method the API answers, and an answer comes back as the API wrote it.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { asksRoutingQuota, optimiseRoute, planDetail, readsRoutingQuota, routingQuota } from "../routing"
import { charterOf } from "../../modules/grants"
import { clientOver, json, scripted } from "./scripted-fetch"

const PLAN = "01a0d3a5-e5e0-7000-8000-000000000011"
const ROUTE = "01a0d3a5-e5e0-7000-8000-000000000012"

describe("the routing calls", () => {
  test("the quota, a Plan and the optimise door ask the paths the API answers", async () => {
    const { fetch, calls } = scripted([() => json({ provider: "fake", families: [] }), () => json({ id: PLAN, legs: [] }), () => json({ id: PLAN, fallback: null }, 202)])
    const client = clientOver(fetch)
    assert.deepEqual(await routingQuota(client), { provider: "fake", families: [] })
    await planDetail(client, PLAN)
    await optimiseRoute(client, ROUTE)
    assert.deepEqual(
      calls.map((call) => `${call.init.method} ${call.url}`),
      [`GET http://api.test/routing/quota`, `GET http://api.test/plans/${PLAN}`, `POST http://api.test/routes/${ROUTE}/optimise`],
    )
    assert.equal(calls[2].init.body, undefined, "optimise takes no body")
  })
})

describe("who is asked the routing quota", () => {
  test("a role viewing the routes is, and one the API would refuse is never asked (Customer Service, Integration Writer)", () => {
    assert.equal(readsRoutingQuota(charterOf("route-planner")), true)
    assert.equal(readsRoutingQuota(charterOf("dispatcher")), true)
    assert.equal(readsRoutingQuota(charterOf("customer-service")), false)
    assert.equal(readsRoutingQuota(charterOf("integration-writer")), false)
    assert.equal(readsRoutingQuota(null), true, "fixture mode has no grants to refuse by")
  })

  test("on the Pilot nobody is asked before /me answers, so a driver opening /routes asks nothing on the way to the Driver App (#714)", () => {
    const meOf = (role: string) => ({ role: { grants: charterOf(role) } })
    assert.equal(asksRoutingQuota({ apiConfigured: true, me: null }), false, "the gate shows the page before /me, and grants unread refuse nothing")
    assert.equal(asksRoutingQuota({ apiConfigured: true, me: meOf("driver") }), false)
    assert.equal(asksRoutingQuota({ apiConfigured: true, me: meOf("route-planner") }), true)
    assert.equal(asksRoutingQuota({ apiConfigured: true, me: meOf("customer-service") }), false)
    assert.equal(asksRoutingQuota({ apiConfigured: false, me: null }), true, "fixture mode's office may")
    assert.equal(asksRoutingQuota({ apiConfigured: false, me: null, fixtureRole: "customer-service" }), false)
  })
})
