import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"

import { GET } from "@/app/driver/manifest.webmanifest/route"
import { metadata, viewport } from "@/app/driver/layout"
import {
  DRIVER_APPLE_TOUCH_ICON,
  DRIVER_BACKGROUND,
  DRIVER_ICONS,
  DRIVER_MANIFEST_PATH,
  DRIVER_START,
  driverManifest,
} from "../web-manifest"

const WEB = join(import.meta.dirname, "..", "..", "..")

/** A PNG's width and height, from its IHDR chunk. */
function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(path)
  assert.equal(bytes.subarray(1, 4).toString("latin1"), "PNG", `${path} is not a PNG`)
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

function assertIconOnDisk(icon: { src: string; sizes: string; type: string }) {
  assert.equal(icon.type, "image/png")
  assert.match(icon.src, /^\/driver-icons\/[a-z0-9-]+\.png$/)
  const [width, height] = icon.sizes.split("x").map(Number)
  assert.deepEqual(pngSize(join(WEB, "public", icon.src)), { width, height }, icon.src)
}

describe("the Driver App's web manifest", () => {
  const manifest = driverManifest()

  test("opens /driver full-screen and upright, its scope the Driver App's pages alone", () => {
    assert.equal(manifest.id, "/driver")
    assert.equal(manifest.start_url, "/driver")
    assert.equal(manifest.scope, "/driver")
    assert.equal(manifest.display, "standalone")
    assert.equal(manifest.orientation, "portrait")
    assert.equal(manifest.name, "Waste Driver App")
    assert.ok((manifest.short_name ?? "").length <= 12, "a home screen cuts a longer short name")
  })

  test("colours itself with the web's background, light and dark", () => {
    assert.equal(manifest.theme_color, DRIVER_BACKGROUND.light)
    assert.equal(manifest.background_color, DRIVER_BACKGROUND.light)
    // The hex values are these tokens in sRGB: a palette change fails here until they follow it.
    const css = readFileSync(join(WEB, "app", "globals.css"), "utf8")
    assert.match(css, /:root \{\s*--background: oklch\(0\.995 0 0\);/)
    assert.match(css, /\.dark \{\s*--background: oklch\(0\.200 0 0\);/)
    assert.deepEqual(DRIVER_BACKGROUND, { light: "#fdfdfd", dark: "#161616" })
  })

  test("lists a 192 and a 512 icon and a maskable one, each a PNG of its size under public/", () => {
    const icons = manifest.icons ?? []
    assert.deepEqual(
      icons.map((icon) => `${icon.sizes} ${icon.purpose}`),
      ["192x192 any", "512x512 any", "512x512 maskable"],
    )
    for (const icon of icons) assertIconOnDisk({ src: icon.src, sizes: icon.sizes ?? "", type: icon.type ?? "" })
    assertIconOnDisk(DRIVER_APPLE_TOUCH_ICON)
  })

  test("is served at its path as JSON of the manifest's own type", async () => {
    assert.equal(DRIVER_MANIFEST_PATH, `${DRIVER_START}/manifest.webmanifest`)
    const response = GET()
    assert.equal(response.headers.get("content-type"), "application/manifest+json; charset=utf-8")
    assert.deepEqual(await response.json(), JSON.parse(JSON.stringify(manifest)))
  })
})

describe("the Driver App's layout", () => {
  test("links the manifest and the apple-touch-icon, and opens as a home-screen app on iOS", () => {
    assert.equal(metadata.manifest, DRIVER_MANIFEST_PATH)
    assert.deepEqual(metadata.appleWebApp, { capable: true, title: "Waste Driver", statusBarStyle: "default" })
    assert.equal(metadata.other?.["apple-mobile-web-app-capable"], "yes")
    const icons = metadata.icons as { apple: { url: string }[]; icon: { url: string }[] }
    assert.deepEqual(icons.apple.map((icon) => icon.url), [DRIVER_APPLE_TOUCH_ICON.src])
    assert.deepEqual(icons.icon.map((icon) => icon.url), ["/driver-icons/icon-192.png", "/driver-icons/icon-512.png"])
  })

  test("reaches under the notch, and never forbids a pinch zoom", () => {
    assert.equal(viewport.viewportFit, "cover")
    assert.equal(viewport.maximumScale, undefined)
    assert.equal(viewport.userScalable, undefined)
  })

  test("is the only layout with a manifest: the office's pages are not installable as the Driver App", () => {
    // The root layout loads the stylesheet and the fonts, which node cannot import: its source is read.
    assert.doesNotMatch(readFileSync(join(WEB, "app", "layout.tsx"), "utf8"), /manifest/)
    for (const file of ["manifest.ts", "manifest.json", "manifest.webmanifest"]) assert.equal(existsSync(join(WEB, "app", file)), false, `app/${file}`)
    assert.equal(DRIVER_ICONS.length, 3)
  })
})
