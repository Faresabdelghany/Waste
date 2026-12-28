import Link from "next/link"
import { PillLink } from "@/components/pill-link"
import { Wordmark } from "@/components/wordmark"
import { features } from "@/lib/features"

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
            Operations for waste and recycling services, from the container to the closed Ticket.
          </p>
        </div>
        <nav aria-label="Platform">
          <p className="site-footer__heading">Platform</p>
          <ul>
            {features.map((feature) => (
              <li key={feature.slug}>
                <Link href={`/${feature.slug}`}>{feature.nav}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Quick links">
          <p className="site-footer__heading">Quick links</p>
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
          <p className="site-footer__heading">Contact</p>
          <ul>
            <li>
              <Link href="/contact">Send us a message</Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  )
}
