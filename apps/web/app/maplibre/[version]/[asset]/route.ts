// MapLibre GL's tile worker (2026-09-16). MapLibre 6 runs its tile parsing in
// a module Worker whose URL it derives from its own module URL and which
// imports `./maplibre-gl-shared.mjs` beside it — a layout Turbopack's chunk
// URLs do not preserve, so the worker never starts and no tile ever loads.
// This handler serves the worker and its shared chunk verbatim from the
// installed package, same-origin, under a version-stamped path so the
// immutable cache header can never pin a stale copy across an upgrade.
// components/maps/use-maplibre.ts points setWorkerUrl here.

import { readFile } from "node:fs/promises"
import path from "node:path"

import { NextResponse } from "next/server"

import { MAPLIBRE_DIST_DIR, MAPLIBRE_WORKER_ASSETS } from "@/lib/map-planning/maplibre-worker-assets"

const VERSION_SHAPE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

// Read through the app's own `node_modules/maplibre-gl`, a pnpm symlink:
// next.config.mjs's `outputFileTracingIncludes` puts the files under that
// path in the deployment's trace, without which every read misses (404).
// `turbopackIgnore` keeps the tracer off the path (#788): a read under the
// working directory with a dynamic rest is traced as a glob of the whole app,
// node_modules included, and on Vercel that glob walks into pnpm's
// self-link `node_modules/.pnpm/node_modules/@waste/web` and fails the build
// at random with "is a symlink causes that causes an infinite loop".
const distDir = path.join(/* turbopackIgnore: true */ process.cwd(), MAPLIBRE_DIST_DIR)

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ version: string; asset: string }> },
) {
  const { version, asset } = await params
  if (!VERSION_SHAPE.test(version) || !MAPLIBRE_WORKER_ASSETS.has(asset)) {
    return new NextResponse("Not found", { status: 404 })
  }
  try {
    // Read as text: a Buffer is no longer a valid Response body under
    // TypeScript 5.9 typings, and the worker is a UTF-8 JavaScript file anyway.
    const body = await readFile(/* turbopackIgnore: true */ path.join(distDir, asset), "utf8")
    return new NextResponse(body, {
      headers: {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    })
  } catch {
    return new NextResponse("Not found", { status: 404 })
  }
}
