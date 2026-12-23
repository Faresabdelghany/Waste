import Link from "next/link"
import { Pill } from "@/components/pill"
import { Wordmark } from "@/components/wordmark"
import { features } from "@/lib/features"
import { homeSections, site } from "@/lib/site"

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap connect">
        <div>
          <h2>Connect with Waste</h2>
          <p>Tell us how many routes you run and what you collect. We will show you a round that looks like your own.</p>
        </div>
        <Pill href="/contact" tone="lime">
          Book a walkthrough
        </Pill>
      </div>
      <div className="wrap site-footer__grid">
        <div>
          <Wordmark />
          <p className="site-footer__line">Operations for waste and recycling services, from the Agreement to the Invoice.</p>
        </div>
        <nav aria-label="Platform">
          <p className="kicker">Platform</p>
          <ul>
            {features.map((feature) => (
              <li key={feature.slug}>
                <Link href={`/${feature.slug}`}>{feature.nav}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Quick links">
          <p className="kicker">Quick links</p>
          <ul>
            <li>
              <Link href="/">Home</Link>
            </li>
            {homeSections.map((section) => (
              <li key={section.id}>
                <Link href={`/#${section.id}`}>{section.label}</Link>
              </li>
            ))}
            <li>
              <Link href="/contact">Book a walkthrough</Link>
            </li>
          </ul>
        </nav>
        <div>
          <p className="kicker">Contact</p>
          <ul>
            <li>
              <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>
            </li>
            <li>
              <a href={`tel:${site.contactPhone.dial}`}>{site.contactPhone.display}</a>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  )
}
