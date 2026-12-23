import Link from "next/link"
import { PillLink } from "@/components/pill-link"
import { SiteMenu } from "@/components/site-menu"
import { Wordmark } from "@/components/wordmark"
import { features } from "@/lib/features"

function FeatureLinks() {
  return features.map((feature) => (
    <li key={feature.slug}>
      <Link href={`/${feature.slug}`}>{feature.nav}</Link>
    </li>
  ))
}

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="wrap site-header__row">
        <Link href="/" className="site-header__home" aria-label="Waste, home">
          <Wordmark />
        </Link>
        <nav className="site-nav" aria-label="Main">
          <Link href="/">Home</Link>
          <Link href="/#about">About</Link>
          {/* Opens on hover and on keyboard focus, with no script. */}
          <div className="site-nav__group">
            <Link href="/#services">Services</Link>
            <ul className="site-nav__panel">
              <FeatureLinks />
            </ul>
          </div>
          <Link href="/#lifecycle">How it works</Link>
          <Link href="/#people">Who it&rsquo;s for</Link>
        </nav>
        <div className="site-header__cta">
          <PillLink href="/contact" tone="ink">
            Book a walkthrough
          </PillLink>
        </div>
        <SiteMenu>
          <ul>
            <li>
              <Link href="/">Home</Link>
            </li>
            <li>
              <Link href="/#about">About</Link>
            </li>
            <FeatureLinks />
            <li>
              <Link href="/#lifecycle">How it works</Link>
            </li>
            <li>
              <Link href="/#people">Who it&rsquo;s for</Link>
            </li>
            <li>
              <Link href="/contact">Book a walkthrough</Link>
            </li>
          </ul>
        </SiteMenu>
      </div>
    </header>
  )
}
