// MapLibre's tile worker is served as static files that
// scripts/maplibre-worker.mjs copies from the installed package into
// public/maplibre/<version>/ (#788). Read through a route handler, its trace
// made Turbopack glob node_modules and failed Vercel's build at random on
// pnpm's self-link, so nothing in the build may trace the package again.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, test } from "node:test"

import nextConfig, { MAPLIBRE_WORKER_HEADERS } from "../../next.config.mjs"
import { copyMaplibreWorker, installedMaplibre, MAPLIBRE_WORKER_ASSETS } from "../../scripts/maplibre-worker.mjs"

describe("the MapLibre worker's static files", () => {
  test("are copied byte for byte under the installed version, and nothing else", () => {
    const out = mkdtempSync(path.join(tmpdir(), "maplibre-worker-"))
    try {
      const { version, distDir } = installedMaplibre()
      assert.equal(copyMaplibreWorker(out), version)
      assert.deepEqual(readdirSync(out), [version])
      assert.deepEqual(readdirSync(path.join(out, version)).sort(), [...MAPLIBRE_WORKER_ASSETS].sort())
      for (const asset of MAPLIBRE_WORKER_ASSETS) {
        assert.equal(readFileSync(path.join(out, version, asset), "utf8"), readFileSync(path.join(distDir, asset), "utf8"), asset)
      }
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })

  test("include every file the worker imports beside itself", () => {
    const { distDir } = installedMaplibre()
    for (const worker of ["maplibre-gl-worker.mjs", "maplibre-gl-worker-dev.mjs"]) {
      const source = readFileSync(path.join(distDir, worker), "utf8")
      const siblings = [...source.matchAll(/from\s*["']\.\/([^"']+)["']/g)].map((match) => match[1])
      assert.ok(siblings.length > 0, worker)
      for (const sibling of siblings) assert.ok(MAPLIBRE_WORKER_ASSETS.includes(sibling), `${worker} imports ${sibling}`)
    }
  })

  test("are cached for good under their version-stamped path", async () => {
    const rules = (await nextConfig.headers?.()) ?? []
    const rule = rules.find((candidate) => candidate.source === "/maplibre/:version/:asset")
    assert.deepEqual(rule?.headers, MAPLIBRE_WORKER_HEADERS)
    assert.match(MAPLIBRE_WORKER_HEADERS[0].value, /immutable/)
  })

  test("are never read from node_modules at run time, so the build traces no package directory", () => {
    assert.equal(nextConfig.outputFileTracingIncludes, undefined)
    assert.equal(existsSync(path.join(import.meta.dirname, "..", "..", "app", "maplibre")), false)
  })
})
