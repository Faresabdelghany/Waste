import type { Metadata } from "next"
import { site, walkthroughMailto } from "@/lib/site"

export const metadata: Metadata = {
  title: "Book a walkthrough",
  description: "Ask for a walkthrough of Waste on a round that looks like your own.",
}

const asks = [
  "Who you are: a municipality, a municipal company or a hauler",
  "Roughly how many routes you run on a normal day",
  "What you collect, and whether you bill by the emptying, the day or the tonne",
  "What you would most like to see: planning, the Driver App, tickets or billing",
]

export default function ContactPage() {
  return (
    <section className="feature-head">
      <div className="wrap contact">
        <div>
          <h1>Book a walkthrough</h1>
          <p className="feature-head__lede">
            Write to us and we will arrange a session on the sample company, Kystbyen Renovation, following one
            service from its Agreement to its Invoice.
          </p>
          {site.contactEmail ? (
            <p>
              <a className="button" href={walkthroughMailto(site.contactEmail)}>
                Write to {site.contactEmail}
              </a>
            </p>
          ) : (
            <p className="contact__pending">The address to write to is added here before the site launches.</p>
          )}
        </div>
        <div className="contact__asks">
          <h2>It helps if you tell us</h2>
          <ul>
            {asks.map((ask) => (
              <li key={ask}>{ask}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
