import type { Metadata, Viewport } from "next"
import type { ReactNode } from "react"
import { Overpass, Schibsted_Grotesk } from "next/font/google"
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"
import { site } from "@/lib/site"
import "./globals.css"

// Overpass descends from the lettering of road signs, which is where a
// collection round is read; Schibsted Grotesk carries the running text.
const display = Overpass({ subsets: ["latin"], variable: "--font-display", weight: ["600", "800", "900"] })
const text = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-text" })

export const metadata: Metadata = {
  title: { default: site.title, template: `%s — ${site.name}` },
  description: site.description,
}

export const viewport: Viewport = {
  themeColor: "#f1f3ef",
}

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
      </body>
    </html>
  )
}
