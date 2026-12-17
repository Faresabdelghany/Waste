// The Driver App's web app manifest (#145, installable as #106's stand-in):
// what a phone needs to put the Driver App on its home screen and open it
// full-screen. It is linked from app/driver/layout.tsx's metadata alone, so
// only /driver and its route screens are installable, and as the Driver App;
// the office's pages link none. Served at DRIVER_MANIFEST_PATH by
// app/driver/manifest.webmanifest/route.ts. The icons are drawn by
// scripts/driver-icons.mjs into public/driver-icons/.
import type { MetadataRoute } from "next"

export const DRIVER_MANIFEST_PATH = "/driver/manifest.webmanifest"

/** The start screen, and the scope: the route screens sit under it, the office's pages and /login do not. */
export const DRIVER_START = "/driver"

export const DRIVER_APP_NAME = "Waste Driver App"
/** What a home screen writes under the icon. */
export const DRIVER_APP_SHORT_NAME = "Waste Driver"

/** globals.css's `--background`, light and dark, in sRGB: the splash screen and the bar above the app. */
export const DRIVER_BACKGROUND = { light: "#fdfdfd", dark: "#161616" } as const

export const DRIVER_APPLE_TOUCH_ICON = { src: "/driver-icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" } as const

export const DRIVER_ICONS = [
  { src: "/driver-icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/driver-icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/driver-icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
] as const satisfies NonNullable<MetadataRoute.Manifest["icons"]>

export function driverManifest(): MetadataRoute.Manifest {
  return {
    id: DRIVER_START,
    name: DRIVER_APP_NAME,
    short_name: DRIVER_APP_SHORT_NAME,
    description: "The driver's routes for the day: start a route, record each stop and its proof of service, and unload.",
    start_url: DRIVER_START,
    scope: DRIVER_START,
    display: "standalone",
    orientation: "portrait",
    theme_color: DRIVER_BACKGROUND.light,
    background_color: DRIVER_BACKGROUND.light,
    icons: DRIVER_ICONS.map((icon) => ({ ...icon })),
  }
}
