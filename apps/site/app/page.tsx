import Link from "next/link"
import { RouteSheet } from "@/components/route-sheet"
import { ScreenShot } from "@/components/screen-shot"
import { featureBySlug, lifecycle } from "@/lib/features"
import { sampleCompany, screens } from "@/lib/screens"

const people = [
  {
    who: "The office",
    where: "Planning, dispatch, tickets, the registry and billing",
    what: "Sees the projects each person was given access to, and every change they make is kept with who made it.",
  },
  {
    who: "Drivers",
    where: "The Driver App",
    what: "See their own assigned Routes and nothing of the office. It runs in the phone's browser and keeps working without signal.",
  },
  {
    who: "Customers and residents",
    where: "The portal and a project's public pages",
    what: "Follow their Tickets, book bulky waste, and look up their Collection Day by address.",
  },
  {
    who: "Service providers",
    where: "The service provider workspace",
    what: "Haulers reach the Service Areas they were awarded, their Routes there and their own Settlements.",
  },
]

const guarantees = [
  {
    title: "Nothing is rewritten",
    body: "Proof of Service, Stock Movements, Decisions and prices are appended. A correction is a new row that names what it replaces, so last March can still be read as it stood.",
  },
  {
    title: "Every date has a from and a to",
    body: "Agreements, placements, schemes and Price Lists are effective-dated. Ask who was served at an address on any day and the answer is the one that was true then.",
  },
  {
    title: "The round does not wait for signal",
    body: "The driver's actions queue on the device and are applied once, in order, when the server answers. The office's record stays the source of truth.",
  },
]

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="wrap hero__grid">
          <div className="hero__copy">
            <h1 className="hero__title">
              <span>Plan the round.</span>
              <span>Run the day.</span>
              <span>Bill what happened.</span>
            </h1>
            <p className="hero__lede">
              Waste is the operations platform for waste and recycling services. Route schemes, dispatch, the
              driver&rsquo;s day, tickets, weighing and billing share one record, for municipalities and the haulers
              who serve them.
            </p>
            <div className="hero__actions">
              <Link href="/contact" className="button">
                Book a walkthrough
              </Link>
              <a href="#lifecycle" className="button button--quiet">
                Follow one service through
              </a>
            </div>
          </div>
          <RouteSheet />
        </div>
      </section>

      <section className="band" id="lifecycle" aria-labelledby="lifecycle-title">
        <div className="wrap">
          <h2 id="lifecycle-title" className="band__title">
            From the Agreement to the Invoice
          </h2>
          <p className="band__lede">
            One collection service passes through six hands before it is paid for. In Waste each of them works on the
            same record, so nothing is typed twice and nothing is lost between them.
          </p>
          <ol className="line">
            {lifecycle.map((slug) => {
              const feature = featureBySlug(slug)
              if (!feature) return null
              return (
                <li key={slug} className="line__stop">
                  <h3>
                    <Link href={`/${feature.slug}`}>{feature.step}</Link>
                  </h3>
                  <p>{feature.summary}</p>
                  <p className="line__more">
                    <Link href={`/${feature.slug}`}>{feature.nav}</Link>
                  </p>
                </li>
              )
            })}
          </ol>
        </div>
      </section>

      <section className="band band--deep" aria-labelledby="product-title">
        <div className="wrap">
          <h2 id="product-title" className="band__title">
            The office and the cab, on the same route
          </h2>
          <p className="band__lede">
            The same Route, RC-1002, as the office follows it and as the driver works it. When the driver failed stop 3,
            the office saw it at once and a Ticket was opened for it. Captured from Waste, signed in to {sampleCompany},
            the sample company.
          </p>
          <div className="shots shots--pair">
            <ScreenShot screen={screens.route} />
            <ScreenShot screen={screens.driverStops} />
          </div>
        </div>
      </section>

      <section className="band band--ink" aria-labelledby="record-title">
        <div className="wrap">
          <h2 id="record-title" className="band__title">
            A record you can stand behind
          </h2>
          <p className="band__lede">
            A municipality answers to its residents and a hauler to its contract. When someone asks what happened on a
            street six months ago, the answer has to be there.
          </p>
          <ul className="guarantees">
            {guarantees.map((item) => (
              <li key={item.title}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="band" aria-labelledby="people-title">
        <div className="wrap">
          <h2 id="people-title" className="band__title">
            Each person sees their part
          </h2>
          <table className="people">
            <thead>
              <tr>
                <th scope="col">Who</th>
                <th scope="col">Where they work</th>
                <th scope="col">What they see</th>
              </tr>
            </thead>
            <tbody>
              {people.map((row) => (
                <tr key={row.who}>
                  <th scope="row">{row.who}</th>
                  <td>{row.where}</td>
                  <td>{row.what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="closing">
        <div className="wrap closing__row">
          <h2>See it on a day like yours.</h2>
          <p>
            Tell us how many routes you run and what you collect. We will walk you through the sample company on a
            round that looks like your own.
          </p>
          <Link href="/contact" className="button">
            Book a walkthrough
          </Link>
        </div>
      </section>
    </>
  )
}
