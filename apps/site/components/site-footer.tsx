import Link from "next/link"
import { Wordmark } from "@/components/wordmark"
import { features } from "@/lib/features"
import { site } from "@/lib/site"

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap site-footer__grid">
        <div>
          <Wordmark />
          <p className="site-footer__line">
            Operations for waste and recycling services, from the Agreement to the Invoice.
          </p>
        </div>
        <nav aria-label="Footer">
          <ul>
            {features.map((feature) => (
              <li key={feature.slug}>
                <Link href={`/${feature.slug}`}>{feature.nav}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          <p>
            <Link href="/contact">Book a walkthrough</Link>
          </p>
          {site.contactEmail ? (
            <p>
              <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>
            </p>
          ) : null}
        </div>
      </div>
    </footer>
  )
}
