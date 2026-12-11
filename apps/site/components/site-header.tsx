import Link from "next/link"
import { Wordmark } from "@/components/wordmark"
import { features } from "@/lib/features"

function NavLinks() {
  return (
    <>
      {features.map((feature) => (
        <li key={feature.slug}>
          <Link href={`/${feature.slug}`}>{feature.nav}</Link>
        </li>
      ))}
    </>
  )
}

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="wrap site-header__row">
        <Link href="/" className="site-header__home" aria-label="Waste, home">
          <Wordmark />
        </Link>
        <nav className="site-nav" aria-label="Product">
          <ul>
            <NavLinks />
          </ul>
        </nav>
        <Link href="/contact" className="button button--small site-header__cta">
          Book a walkthrough
        </Link>
        {/* The small-screen menu is a disclosure, so it works before any script loads. */}
        <details className="site-menu">
          <summary>Menu</summary>
          <nav aria-label="Product, small screens">
            <ul>
              <NavLinks />
              <li>
                <Link href="/contact">Book a walkthrough</Link>
              </li>
            </ul>
          </nav>
        </details>
      </div>
    </header>
  )
}
