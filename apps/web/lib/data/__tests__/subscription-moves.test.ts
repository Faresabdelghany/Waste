// What a move to another subscription offers (#771): the project's
// subscriptions at the place the container, the subscription or the
// agreement serves at, in force from the day picked, never the one it serves.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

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
