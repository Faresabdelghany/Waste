// An office page's times on the project's clock whatever the browser's (#721).
// A Dispatcher or a Route Planner views no configure.organization, so the
// organisation module holds no project for it and a route's Sessions, Messages
// and Activity — and a scheme's generation runs — read on the browser's clock.
// `/me` names the person's projects with their timezone for every role: the
// clock falls back to it. This file runs in Africa/Cairo (UTC+2 in December),
// an hour off Copenhagen (UTC+1), so a time read on the browser's clock shows.
process.env.TZ = "Africa/Cairo"

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { RouteMessage } from "@waste/contracts/route-messages"

import { shownOn } from "@/lib/format/clock"
import { projectTimezoneIn, projectWebIdOf } from "../records/me-projects"
import { messageLine } from "../records/route-messages"
import { askedAgain } from "../records/server-records"
import { ApiProblem, unansweredProblem } from "../problem"
import { UNREACHABLE_STATUS } from "../client"

const copenhagen = { id: "01a0d2a4-a280-7002-8000-000000000001", name: "Copenhagen Central", timezone: "Europe/Copenhagen", currency: "DKK" }
const projectId = projectWebIdOf(copenhagen)
const STARTED = "2026-12-12T09:26:00.000Z"

describe("the project's clock, for a role that does not view the organisation", () => {
  test("the browser here is on Cairo's clock, an hour off Copenhagen's", () => {
    assert.equal(new Date(STARTED).getHours(), 11)
    assert.equal(shownOn(STARTED, undefined), "2026-12-12 11:26")
  })

  test("is /me's project where the organisation module holds none", () => {
    const timezone = projectTimezoneIn(projectId, [], [copenhagen])
    assert.equal(timezone, "Europe/Copenhagen")
    assert.equal(shownOn(STARTED, timezone), "2026-12-12 10:26", "the Overview's 10:26, not the browser's 11:26")
  })

  test("is the organisation's record where the store holds it", () => {
    const record = { id: projectId, submittedValues: { timezone: "Europe/London" } }
    assert.equal(projectTimezoneIn(projectId, [record], [copenhagen]), "Europe/London")
  })

  test("is undefined only where neither names the project", () => {
    assert.equal(projectTimezoneIn(projectId, [], undefined), undefined)
    assert.equal(projectTimezoneIn(projectId, [], []), undefined)
    assert.equal(projectTimezoneIn(undefined, [], [copenhagen]), undefined)
    assert.equal(projectTimezoneIn("project-elsewhere", [], [copenhagen]), undefined)
  })

  test("a route's message reads on it: 10:30 for a message recorded at 09:30 UTC", () => {
    const message: RouteMessage = {
      id: "01a0d2a4-a280-7099-8000-000000000001",
      projectId: copenhagen.id,
      routeId: "01a0d2a4-a280-7098-8000-000000000001",
      author: "driver",
      sentBy: "01a0d2a4-a280-7097-8000-000000000001",
      senderName: "Mette",
      driverId: "01a0d2a4-a280-7096-8000-000000000001",
      body: "At the gate",
      recordedAt: "2026-12-12T09:30:00.000Z",
    }
    assert.equal(messageLine(message, projectTimezoneIn(projectId, [], [copenhagen])).when, "2026-12-12 10:30")
  })
})

describe("a row's history read failed on the way", () => {
  test("is asked again before it is told, so a first open's dropped read does not say the API could not be reached", async () => {
    let asked = 0
    const rows = await askedAgain(
      async () => {
        asked += 1
        if (asked === 1) throw new ApiProblem(unansweredProblem(UNREACHABLE_STATUS))
        return ["thread"]
      },
      () => true,
      [0],
    )
    assert.deepEqual(rows, ["thread"])
    assert.equal(asked, 2)
  })
})
