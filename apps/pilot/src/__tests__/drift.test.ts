import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { describe, test } from "node:test"

import { turboTaskEnv } from "@waste/tooling/turbo"

import { apiCommitOf, type Commits, differenceBetween, DRIFT_INTERVAL_MS, DRIFT_TIMEOUT_MS, judge, noneTheWebs, onlyUnreleased, watchDrift, webCommitOf } from "../drift"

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

  test("the web's build is cached by its commit: a push that leaves the web's files alone would otherwise replay the last build, version.json included", () => {
    assert.ok(turboTaskEnv("@waste/web#build").includes("NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA"))
  })

  test("takes a difference only in what CI ignores as the same build", () => {
    assert.equal(onlyUnreleased(["docs/adr/0001.md", "apps/web/CLAUDE.md", ".remember/now.txt"]), true)
    assert.equal(onlyUnreleased(["docs/x.md", "apps/web/package.json"]), false)
  })

  test("judges equal commits, documentation-only differences, real differences and unreadable sides", async () => {
    const none = async () => null
    assert.equal((await judge({ web: { commit: A }, api: { commit: A } }, none)).same, true)
    assert.equal((await judge({ web: { commit: A }, api: { commit: B } }, async () => ({ files: ["README.md"], newer: A }))).same, true)
    const drift = await judge({ web: { commit: A }, api: { commit: B } }, async () => ({ files: ["apps/web/app/page.tsx"], newer: B }))
    assert.deepEqual(drift, { same: false, line: `web runs ${A} but API runs ${B}` })
    assert.equal((await judge({ web: { commit: A }, api: { commit: B } }, none)).same, false)
    assert.match((await judge({ web: { problem: "down" }, api: { commit: B } }, none)).line, /cannot compare: web: down; API b{40}/)
  })

  test("takes a web behind the API by changes it is not built from as the same build, and an API behind by them as drift", async () => {
    const commits: Commits = { web: { commit: A }, api: { commit: B } }
    const migration = ["packages/db/migrations/0130_pgboss_row_security.sql", "packages/db/migrations/meta/_journal.json", "docs/x.md"]
    assert.equal((await judge(commits, async () => ({ files: migration, newer: B }))).same, true)
    assert.equal((await judge(commits, async () => ({ files: migration, newer: A }))).same, false, "the API is the one behind: its release never came")
    for (const webs of ["apps/web/app/page.tsx", "packages/domain/src/ids.ts", "pnpm-lock.yaml"]) {
      assert.equal((await judge(commits, async () => ({ files: [...migration, webs], newer: B }))).same, false, webs)
    }
  })

  test("names as not the web's exactly the workspace packages the web does not depend on", () => {
    const root = new URL("../../../../", import.meta.url)
    const packages = new Map<string, { folder: string; needs: string[] }>()
    for (const parent of ["apps", "packages"]) {
      for (const name of readdirSync(new URL(parent, root))) {
        const file = new URL(`${parent}/${name}/package.json`, root)
        if (!existsSync(file)) continue
        const manifest = JSON.parse(readFileSync(file, "utf8")) as { name: string; dependencies?: object; devDependencies?: object }
        packages.set(manifest.name, { folder: `${parent}/${name}`, needs: Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }) })
      }
    }
    const webs = new Set<string>()
    const visit = (name: string) => {
      const found = packages.get(name)
      if (found === undefined || webs.has(found.folder)) return
      webs.add(found.folder)
      found.needs.forEach(visit)
    }
    const web = [...packages].find(([, { folder }]) => folder === "apps/web")
    assert.ok(web)
    visit(web[0])
    for (const { folder } of packages.values()) assert.equal(noneTheWebs([`${folder}/src/file.ts`]), !webs.has(folder), folder)
  })

  test("reads which commit is newer, and both names of a moved file, off GitHub's comparison", async () => {
    const moved = { status: "ahead", files: [{ filename: "apps/api/src/a.ts", previous_filename: "apps/web/lib/a.ts" }] }
    const github = (answers: Record<string, unknown>) => ({ read: async <T,>(path: string) => answers[path] as T })
    assert.deepEqual(await differenceBetween(github({ [`/compare/${A}...${B}`]: moved }), A, B), { files: ["apps/web/lib/a.ts", "apps/api/src/a.ts"], newer: B })
    const behind = github({ [`/compare/${A}...${B}`]: { status: "behind", files: [] }, [`/compare/${B}...${A}`]: moved })
    assert.equal((await differenceBetween(behind, A, B))?.newer, A)
    assert.equal(await differenceBetween(github({ [`/compare/${A}...${B}`]: { status: "diverged", files: [] } }), A, B), null)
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
