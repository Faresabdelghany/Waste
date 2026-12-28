import type { Metadata } from "next"
import { ContactForm } from "@/components/contact-form"

export const metadata: Metadata = {
  title: "Book a walkthrough",
  description: "Ask for a walkthrough of Waste on a round that looks like your own.",
}

const asks = [
  "Who you are: a municipality, a municipal company or a hauler",
  "Roughly how many routes you run on a normal day",
  "What you collect, and roughly how many containers you look after",
  "What you would most like to see: planning, the Driver App, containers or tickets",
]

export default function ContactPage() {
  return (
    <section className="wrap contact">
      <div>
        <h1>Book a walkthrough</h1>
        <p>
          We will follow one container from its Property to the Route that empties it, on the sample company Kystbyen Renovation.
        </p>
        <ContactForm />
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
