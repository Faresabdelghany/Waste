// What a move to another subscription offers (#771): the project's
// subscriptions at the place the container, the subscription or the
// agreement serves at, in force from the day picked, never the one it serves.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { SERVING_KEY } from "../../prototype/route-schemes/matching"
import type { BusinessRecord } from "../business-modules"
import { agreementSources, containerSource, moveTargetOptions, subscriptionSource } from "../subscription-moves"

const PROJECT = "project-01a0d2a4-a280-7002-8000-000000000001"
const OTHER_PROJECT = "project-01a0d2a4-a280-7002-8000-000000000002"
const PROPERTY = "property-01a0d2a4-a280-7010-8000-000000000001"
const OTHER_PROPERTY = "property-01a0d2a4-a280-7010-8000-000000000002"
const OLD_AGREEMENT = "agreement-01a0d2a4-a280-7012-8000-000000000001"
const NEW_AGREEMENT = "agreement-01a0d2a4-a280-7012-8000-000000000002"

function row(id: string, recordKind: string, values: Record<string, string>, facts: Record<string, string> = {}): BusinessRecord {
  return { id, name: id, context: "", status: "Active", owner: "", value: "", updated: "", description: "", facts, related: [], source: "Waste API", freshness: "Now", projectIds: [PROJECT], recordKind, submittedValues: values }
}

const subscription = (id: string, values: Record<string, string>) =>
  row(`subscription-${id}`, "Subscription", { projectId: PROJECT, propertyId: PROPERTY, validFrom: "2026-01-01", ...values }, { Property: "Parkvej 18" })

const old = subscription("old", { agreementId: OLD_AGREEMENT, validTo: "2026-12-31" })
const renewed = subscription("renewed", { agreementId: NEW_AGREEMENT, validFrom: "2026-12-14" })
const elsewhere = subscription("elsewhere", { agreementId: NEW_AGREEMENT, propertyId: OTHER_PROPERTY })
const otherProject = subscription("other-project", { agreementId: NEW_AGREEMENT, projectId: OTHER_PROJECT })
const ended = subscription("ended", { agreementId: NEW_AGREEMENT, validTo: "2026-12-13" })
const subscriptions = [old, renewed, elsewhere, otherProject, ended]

const container = row("container-01a0d2a4-a280-7014-8000-000000000001", "Container", { projectId: PROJECT, subscriptionId: old.id })

describe("a move's subscriptions", () => {
  test("a container's: the project's at its place, in force from the day, never the one it serves", () => {
    const from = containerSource(container, subscriptions)
    assert.ok(from !== undefined)
    assert.deepEqual(moveTargetOptions(subscriptions, [from], "2026-12-14"), [{ value: renewed.id, label: `${renewed.id} · Parkvej 18` }])
  })

  test("nothing before the first day is picked, and a subscription not yet in force is not offered", () => {
    const from = containerSource(container, subscriptions)
    assert.ok(from !== undefined)
    assert.deepEqual(moveTargetOptions(subscriptions, [from], undefined), [])
    assert.deepEqual(moveTargetOptions(subscriptions, [from], "2026-12-13").map((option) => option.value), [ended.id], "the day an ended one is still in force, the renewal not yet")
  })

  test("a container serving nowhere the store reads moves nowhere", () => {
    assert.equal(containerSource(row(container.id, "Container", { projectId: PROJECT }), subscriptions), undefined)
  })

  test("a subscription's and an agreement's containers move from each of its subscriptions' places", () => {
    const fromSubscription = subscriptionSource(old)
    assert.ok(fromSubscription !== undefined)
    assert.deepEqual(moveTargetOptions(subscriptions, [fromSubscription], "2026-12-14").map((option) => option.value), [renewed.id])
    const agreement = row(OLD_AGREEMENT, "Agreement", { projectId: PROJECT })
    assert.deepEqual(agreementSources(agreement, subscriptions).map((source) => source.subscriptionId), [old.id])
  })
})

describe("one container's move, held to the new product as the API holds it (#779)", () => {
  const product = (id: string, values: Record<string, string>) => row(`product-${id}`, "Product", values)
  const residual660 = product("residual-660", { containerType: "type-660", wasteFraction: "fraction-residual" })
  const residual240 = product("residual-240", { containerType: "type-240", wasteFraction: "fraction-residual" })
  const paper660 = product("paper-660", { containerType: "type-660", wasteFraction: "fraction-paper" })
  const anything = product("anything", {})
  const products = [residual660, residual240, paper660, anything]
  const under = (id: string, productId: string, quantity = "1") => subscription(id, { agreementId: NEW_AGREEMENT, productId, quantity })
  const fits = under("fits", residual660.id)
  const wrongSize = under("wrong-size", residual240.id)
  const wrongFraction = under("wrong-fraction", paper660.id)
  const any = under("any", anything.id)
  const unread = under("unread", "product-unread")
  const offered = [old, fits, wrongSize, wrongFraction, any, unread]
  const bin = row(container.id, "Container", { projectId: PROJECT, subscriptionId: old.id, containerType: "type-660", wasteFraction: "fraction-residual" })

  test("offers only the subscriptions whose product takes the container's type and fraction, a product naming neither or unread left to the API", () => {
    const from = containerSource(bin, offered)
    assert.ok(from !== undefined)
    assert.deepEqual(
      moveTargetOptions(offered, [from], "2026-12-14", { container: bin, products, containers: [bin] }).map((option) => option.value),
      [fits.id, any.id, unread.id],
    )
  })

  test("lists a subscription holding its quantity from the day disabled, saying so, as Issue into service does", () => {
    const from = containerSource(bin, offered)
    assert.ok(from !== undefined)
    const serving = JSON.stringify({ asOf: "2026-12-13", periods: [{ from: "2026-01-01", until: null, areaIds: [], fractions: [], subscriptionId: fits.id }] })
    const neighbour = row("container-01a0d2a4-a280-7014-8000-000000000002", "Container", { projectId: PROJECT, [SERVING_KEY]: serving })
    const [full] = moveTargetOptions([fits], [from], "2026-12-14", { container: bin, products, containers: [bin, neighbour] })
    assert.deepEqual(full, { value: fits.id, label: `${fits.id} · Parkvej 18 · full: 1 of 1 in service`, disabled: true })
  })
})
