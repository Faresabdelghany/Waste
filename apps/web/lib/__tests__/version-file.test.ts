// The web build names its commit in public/version.json (#791), which the
// Pilot drift check reads beside the API's `build.commit` on /healthz.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, test } from "node:test"

import { versionOf, writeVersionFile } from "../../scripts/version-file.mjs"

const SHA = "4584152e0c1d2b3a4f5e6d7c8b9a0f1e2d3c4b5a"

describe("the web's version file", () => {
  test("names the commit Vercel built from, and null anywhere else", () => {
    assert.deepEqual(versionOf({ NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: ` ${SHA} ` }), { commit: SHA })
    assert.deepEqual(versionOf({ NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: "" }), { commit: null })
    assert.deepEqual(versionOf({ NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: "main" }), { commit: null })
    assert.deepEqual(versionOf({}), { commit: null })
  })

  test("is written as JSON", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "version-file-"))
    try {
      const file = path.join(dir, "public", "version.json")
      writeVersionFile({ NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: SHA }, file)
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { commit: SHA })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
