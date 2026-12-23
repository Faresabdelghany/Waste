// MapLibre GL's tile worker, as static files (2026-09-16, #788). MapLibre 6
// runs its tile parsing in a module Worker whose URL it derives from its own
// module URL and which imports `./maplibre-gl-shared.mjs` beside it — a
// layout Turbopack's chunk URLs do not preserve, so the worker never starts
// and no tile ever loads. This copies the worker and its shared chunk from the
// installed package into public/maplibre/<version>/, served same-origin under
// a version-stamped path so next.config.mjs's immutable cache header can never
// pin a stale copy across an upgrade. components/maps/use-maplibre.ts points
// setWorkerUrl there. The package's `dev` and `build` scripts run it first,
// and the copy is not committed.
//
// It was a route handler reading node_modules until #788: tracing that route
// for a deployment made Turbopack glob node_modules, which on Vercel met
// pnpm's self-link `node_modules/.pnpm/node_modules/@waste/web` and failed the
// build at random ("is a symlink causes that causes an infinite loop").
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const MAPLIBRE_WORKER_ASSETS = [
  "maplibre-gl-worker.mjs",
  "maplibre-gl-worker-dev.mjs",
  "maplibre-gl-shared.mjs",
  "maplibre-gl-shared-dev.mjs",
]

/** Where the copies go, under the app's `public/`, so the URL is `/maplibre/<version>/<asset>`. */
export const PUBLIC_MAPLIBRE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "maplibre")

export function installedMaplibre() {
  const packageJson = createRequire(import.meta.url).resolve("maplibre-gl/package.json")
  const { version } = JSON.parse(readFileSync(packageJson, "utf8"))
  return { version, distDir: join(dirname(packageJson), "dist") }
}

export function copyMaplibreWorker(out = PUBLIC_MAPLIBRE_DIR) {
  const { version, distDir } = installedMaplibre()
  rmSync(out, { recursive: true, force: true })
  mkdirSync(join(out, version), { recursive: true })
  for (const asset of MAPLIBRE_WORKER_ASSETS) copyFileSync(join(distDir, asset), join(out, version, asset))
  return version
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`maplibre worker ${copyMaplibreWorker()} copied to public/maplibre/`)
}
