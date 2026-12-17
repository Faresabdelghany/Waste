// The Driver App's web app manifest (lib/driver/web-manifest.ts says what it
// holds and why it is the driver's alone). It reads nothing of the request,
// so the build prerenders it.
import { driverManifest } from "@/lib/driver/web-manifest"

export function GET(): Response {
  return new Response(JSON.stringify(driverManifest()), {
    headers: { "content-type": "application/manifest+json; charset=utf-8" },
  })
}
