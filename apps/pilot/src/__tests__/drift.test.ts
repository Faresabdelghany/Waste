import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { apiCommitOf, type Commits, DRIFT_INTERVAL_MS, DRIFT_TIMEOUT_MS, judge, onlyUnreleased, watchDrift, webCommitOf } from "../drift"

const A = "a".repeat(40)
const B = "b".repeat(40)
const health = (commit: string | null) => ({ status: "ok", time: "2026-12-13T20:00:00.000Z", build: commit === null ? null : { commit } })

describe("the Pilot drift check", () => {
  test("reads the web's commit off version.json and the API's off /healthz", () => {
    assert.deepEqual(webCommitOf(200, { commit: A }), { commit: A })
    assert.match((webCommitOf(200, { commit: null }) as { problem: string }).problem, /names no commit/)
    assert.match((webCommitOf(404, null) as { problem: string }).problem, /answered 404/)
    assert.deepEqual(apiCommitOf(200, health(B)), { commit: B })
    assert.match((apiCommitOf(200, health(null)) as { problem: string }).problem, /names no build/)
    assert.match((apiCommitOf(502, null) as { problem: string }).problem, /answered 502/)
  })

  test("takes a difference only in what CI ignores as the same build", () => {
    assert.equal(onlyUnreleased(["docs/adr/0001.md", "apps/web/CLAUDE.md", ".remember/now.txt"]), true)
    assert.equal(onlyUnreleased(["docs/x.md", "apps/web/package.json"]), false)
  })

  test("judges equal commits, documentation-only differences, real differences and unreadable sides", async () => {
    const none = async () => null
    assert.equal((await judge({ web: { commit: A }, api: { commit: A } }, none)).same, true)
    assert.equal((await judge({ web: { commit: A }, api: { commit: B } }, async () => ["README.md"])).same, true)
    const drift = await judge({ web: { commit: A }, api: { commit: B } }, async () => ["apps/api/src/app.ts"])
    assert.deepEqual(drift, { same: false, line: `web runs ${A} but API runs ${B}` })
    assert.equal((await judge({ web: { commit: A }, api: { commit: B } }, none)).same, false)
    assert.match((await judge({ web: { problem: "down" }, api: { commit: B } }, none)).line, /cannot compare: web: down; API b{40}/)
  })

  function clock() {
    let t = 0
    return { now: () => t, sleep: async (ms: number) => void (t += ms) }
  }

  test("passes as soon as the two agree", async () => {
    const reads: Commits[] = [{ web: { commit: A }, api: { commit: B } }, { web: { commit: A }, api: { commit: A } }]
    const outcome = await watchDrift({ read: async () => reads.shift()!, between: async () => null, underWay: async () => null, ...clock(), log: () => {} })
    assert.equal(outcome.verdict, "same")
  })

  test("stands aside while a release is under way", async () => {
    const outcome = await watchDrift({ read: async () => ({ web: { commit: A }, api: { commit: B } }), between: async () => null, underWay: async () => "https://github.com/run/1", ...clock(), log: () => {} })
    assert.equal(outcome.verdict, "standing-aside")
  })

  test("fails with both commits once a difference outlasts the timeout", async () => {
    let reads = 0
    await assert.rejects(
      watchDrift({ read: async () => (reads++, { web: { commit: A }, api: { commit: B } }), between: async () => null, underWay: async () => null, ...clock(), log: () => {} }),
      new RegExp(`still differ after 20 minutes: web runs ${A} but API runs ${B}`),
    )
    assert.equal(reads, DRIFT_TIMEOUT_MS / DRIFT_INTERVAL_MS + 1)
  })
})
