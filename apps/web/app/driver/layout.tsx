import type { Metadata, Viewport } from "next"
import type { ReactNode } from "react"

import { DriverAppProvider } from "@/components/waste/driver/driver-app-provider"
import {
  DRIVER_APP_NAME,
  DRIVER_APP_SHORT_NAME,
  DRIVER_APPLE_TOUCH_ICON,
  DRIVER_BACKGROUND,
  DRIVER_ICONS,
  DRIVER_MANIFEST_PATH,
} from "@/lib/driver/web-manifest"

// The Driver App's own manifest, icons and iOS home-screen settings
// (lib/driver/web-manifest.ts): installable from /driver and its route
// screens alone, opening full-screen. Next writes `mobile-web-app-capable`
// for `appleWebApp.capable`; iOS before 17.4 reads only the `apple-` name,
// so `other` writes it too.
export const metadata: Metadata = {
  title: DRIVER_APP_NAME,
  applicationName: DRIVER_APP_NAME,
  manifest: DRIVER_MANIFEST_PATH,
  icons: {
    icon: DRIVER_ICONS.filter((icon) => icon.purpose === "any").map(({ src, sizes, type }) => ({ url: src, sizes, type })),
    apple: [{ url: DRIVER_APPLE_TOUCH_ICON.src, sizes: DRIVER_APPLE_TOUCH_ICON.sizes, type: DRIVER_APPLE_TOUCH_ICON.type }],
  },
  appleWebApp: { capable: true, title: DRIVER_APP_SHORT_NAME, statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
}

// `viewport-fit=cover` lets the page reach under the notch and the home bar,
// and DriverFrame pads by the safe-area insets so nothing sits beneath them.
// No `maximum-scale`: Android would refuse a driver's pinch zoom with it. A
// field's text stays at 16 px instead (globals.css), which is what keeps iOS
// from zooming into a field on focus.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: DRIVER_BACKGROUND.light },
    { media: "(prefers-color-scheme: dark)", color: DRIVER_BACKGROUND.dark },
  ],
}

// The Driver App (Issue #145): one provider around the start screen and every
// route, so the Command Queue's controller outlives a move between them.
export default function DriverLayout({ children }: { children: ReactNode }) {
  return <DriverAppProvider>{children}</DriverAppProvider>
}
