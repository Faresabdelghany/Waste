import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { completionOf } from "../commands/billing-runs"

describe("a billing run's completion (#722)", () => {
  const created = new Date("2026-12-12T09:40:46.168Z")

  test("is the caller's clock at the finish once it has passed the run's creation", () => {
    const later = new Date("2026-12-12T09:40:47.002Z")
    assert.equal(completionOf(created, later), later)
    assert.equal(completionOf(created, new Date(created)).getTime(), created.getTime(), "the same instant, as a run on a fixed clock is")
  })

  test("is never before the run was created, as a resumed run's finish on a clock behind its creator's would have it", () => {
    const behind = new Date("2026-12-12T09:40:46.148Z")
    assert.equal(completionOf(created, behind), created)
  })
})
