import Link from "next/link"
import { PillLink } from "@/components/pill-link"
import { Wordmark } from "@/components/wordmark"
import { features } from "@/lib/features"
import { site } from "@/lib/site"

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap connect">
        <div>
          <h2>Connect with Waste</h2>
          <p>Tell us how many routes you run and what you collect. We will show you a round that looks like your own.</p>
        </div>
        <PillLink href="/contact" tone="lime">
          Book a walkthrough
        </PillLink>
      </div>
      <div className="wrap site-footer__grid">
        <div>
          <Wordmark />
          <p className="site-footer__line">
            Operations for waste and recycling services, from the Agreement to the Invoice.
          </p>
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
            <li>
              <Link href="/#about">About</Link>
            </li>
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
        </nav>
        <div>
          <p className="kicker">Contact</p>
          <ul>
            <li>
              <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>
            </li>
            <li>
              <a href={site.contactPhone.href}>{site.contactPhone.label}</a>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  )
}
