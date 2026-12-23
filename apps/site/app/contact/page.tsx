import type { Metadata } from "next"
import { site } from "@/lib/site"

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

// The site is static and has no server to receive a form, so the form hands
// its fields to the visitor's mail program, addressed to `site.contactEmail`.
// A form service can take its place later by changing `action` alone.
const action = `mailto:${site.contactEmail}?subject=${encodeURIComponent("A walkthrough of Waste")}`

export default function ContactPage() {
  return (
    <section className="wrap contact">
      <div>
        <p className="kicker">Contact</p>
        <h1>Book a walkthrough</h1>
        <p>We will follow one service from its Agreement to its Invoice, on the sample company Kystbyen Renovation.</p>
        <form className="form" method="post" action={action} encType="text/plain">
          <label>
            Name
            <input autoComplete="name" required maxLength={100} name="name" />
          </label>
          <label>
            Email
            <input type="email" autoComplete="email" required maxLength={200} name="email" />
          </label>
          <label className="form__wide">
            <div>
              Phone <span>(optional)</span>
            </div>
            <input type="tel" autoComplete="tel" maxLength={40} name="phone" />
          </label>
          <label className="form__wide">
            Message
            <textarea name="message" rows={4} required maxLength={3000} />
          </label>
          <button className="pill pill--ink pill--plain" type="submit">
            Send message
          </button>
        </form>
        <p className="note">
          Or write to <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>, or call{" "}
          <a href={`tel:${site.contactPhone.dial}`}>{site.contactPhone.display}</a>.
        </p>
      </div>
      <div className="contact__asks">
        <h2>It helps if you tell us</h2>
        <ul>
          {asks.map((ask) => (
            <li key={ask}>{ask}</li>
          ))}
        </ul>
      </div>
    </section>
  )
}
