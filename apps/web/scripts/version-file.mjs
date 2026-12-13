// Which commit this web build is (#791), as a static file: public/version.json,
// `{"commit": "<40 hex digits>" | null}`, from the same
// `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA` lib/driver/app-version.ts bakes in. The
// Pilot drift check (.github/workflows/pilot-drift.yml, apps/pilot/src/drift.ts)
// reads it beside the API's `build.commit` on /healthz. A static file and not
// a route, so the deployment traces nothing for it (#788). The `build` script
// runs it before `next build`; the file is not committed.
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const VERSION_FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "version.json")

/**
 * The commit Vercel built from, or null anywhere else (a local build included).
 * @param {Readonly<Record<string, string | undefined>>} env
 */
export function versionOf(env) {
  const commit = env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.trim().toLowerCase()
  return { commit: commit && /^[0-9a-f]{40}$/.test(commit) ? commit : null }
}

/**
 * @param {Readonly<Record<string, string | undefined>>} [env]
 * @param {string} [file]
 */
export function writeVersionFile(env = process.env, file = VERSION_FILE) {
  const version = versionOf(env)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(version)}\n`)
  return version
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`public/version.json: ${JSON.stringify(writeVersionFile())}`)
}
