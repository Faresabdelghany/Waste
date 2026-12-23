import Link from "next/link"
import { Pill } from "@/components/pill"
import { Wordmark } from "@/components/wordmark"
import { features } from "@/lib/features"
import { homeSections } from "@/lib/site"

function FeatureLinks() {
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
  const [about, ...rest] = homeSections
  return (
    <header className="site-header">
      <div className="wrap site-header__row">
        <Link href="/" className="site-header__home" aria-label="Waste, home">
          <Wordmark />
        </Link>
        <nav className="site-nav" aria-label="Main">
          <Link href="/">Home</Link>
          <Link href={`/#${about.id}`}>{about.label}</Link>
          <div className="site-nav__group">
            <Link href="/#services">Services</Link>
            <ul className="site-nav__panel">
              <FeatureLinks />
            </ul>
          </div>
          {rest.map((section) => (
            <Link key={section.id} href={`/#${section.id}`}>
              {section.label}
            </Link>
          ))}
        </nav>
        <div className="site-header__cta">
          <Pill href="/contact" tone="ink">
            Book a walkthrough
          </Pill>
        </div>
        {/* The small-screen menu is a disclosure, so it works before any script loads. */}
        <details className="site-menu">
          <summary>Menu</summary>
          <nav aria-label="Main, small screens">
            <ul>
              <FeatureLinks />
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
