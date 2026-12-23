import Link from "next/link"
import { PillLink } from "@/components/pill-link"
import { RoundHero } from "@/components/round-hero"
import { ScreenShot } from "@/components/screen-shot"
import { DriverPhoneExample } from "@/components/specimens"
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
    what: "See their own assigned Routes and nothing of the office. It is an app for Android and iOS, and it keeps working without signal.",
  },
  {
    who: "Customers and residents",
    where: "The portal and a project's public pages",
    what: "See their properties in the portal, and look up their Collection Day by address.",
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
    body: "Proof of Service, Stock Movements, Decisions and prices are appended. A correction is a new row that names what it replaces.",
  },
  {
    title: "Every date has a from and a to",
    body: "Ask who was served at an address on any day, and the answer is the one that was true then.",
  },
  {
    title: "The round does not wait for signal",
    body: "The driver's actions queue on the device and are applied once, in order, when the server answers.",
  },
  {
    title: "Every price can be explained",
    body: "Each invoice line can be traced back to the Pickup, the weight or the day of hire behind it.",
  },
]

const audiences = ["Municipalities", "Municipal companies", "Haulers", "Recycling centres"]

function Arrow() {
  return (
    <span className="pill__disc" aria-hidden="true">
      <svg viewBox="0 0 12 12" width="12" height="12">
        <path d="M2.5 9.5l7-7M4 2.5h5.5V8" fill="none" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    </span>
  )
}

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <RoundHero>
          <h1>
            Plan the round. Run&nbsp;the&nbsp;day. Bill&nbsp;what&nbsp;happened.
          </h1>
          <p>One operations platform for waste and recycling, for municipalities and the haulers who serve them.</p>
          <PillLink href="/contact" tone="lime">
            Book a walkthrough
          </PillLink>
        </RoundHero>
      </section>

      <ul className="wrap audiences" aria-label="Made for">
        {audiences.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>

      <section className="wrap section about" id="about" aria-labelledby="about-title">
        <div>
          <p className="kicker">About us</p>
          <h2 id="about-title" className="barred">
            Meet Waste: one record for the whole service
          </h2>
          <p>
            Planning, dispatch, the driver&rsquo;s day, tickets, weighing and billing share one record. Nothing is
            typed twice, and nothing is lost between the office and the road.
          </p>
          <p>When someone asks what happened on a street six months ago, the answer is there.</p>
          <PillLink href="/customers">Learn more</PillLink>
        </div>
        <div className="photo photo--road" />
      </section>

      <section className="wrap" id="services" aria-labelledby="services-title">
        <div className="panel">
          <p className="kicker">Services</p>
          <h2 id="services-title" className="barred">
            Smart solutions for every round
          </h2>
          <div className="bento">
            <Link href="/execution" className="scene scene--forest">
              <h3>Collection day</h3>
              <p>Dispatch the Route, follow the driver and keep proof of every Pickup.</p>
              <span className="pill pill--glass">
                Learn more
                <Arrow />
              </span>
            </Link>
            <Link href="/planning" className="tile tile--forest">
              <p>One Route Scheme generates every day&rsquo;s Routes.</p>
              <h3>Plan the round once</h3>
              <Arrow />
            </Link>
            <Link href="/billing" className="tile tile--ink">
              <p>Every invoice line shows where its price came from.</p>
              <h3>Bill what happened</h3>
              <Arrow />
            </Link>
          </div>
        </div>
      </section>

      <section className="wrap section driver" aria-labelledby="driver-title">
        <div>
          <h2 id="driver-title">
            We help your drivers finish the round <mark>without signal.</mark>
          </h2>
          <div className="photo photo--autumn" />
        </div>
        <div>
          <p>
            The Driver App shows each driver their own Routes and nothing else. Every action waits safely on the
            phone until the signal returns, and is applied once, in order.
          </p>
          <Link href="/execution" className="text-link">
            Learn more
          </Link>
        </div>
        <div className="phone">
          <DriverPhoneExample />
        </div>
      </section>

      <section className="dark" id="lifecycle" aria-labelledby="lifecycle-title">
        <div className="wrap dark__row">
          <div>
            <p className="kicker">How it works</p>
            <h2 id="lifecycle-title">From the Agreement to the Invoice</h2>
            <p>Six steps, one after the other, all on the same record.</p>
          </div>
          <ol className="rail" tabIndex={0} aria-label="The six steps">
            {lifecycle.map((slug, index) => {
              const feature = featureBySlug(slug)
              if (!feature) return null
              return (
                <li key={slug}>
                  <Link href={`/${slug}`} className={`step step--${index + 1}`}>
                    <div>
                      <h3>
                        {index + 1}. {feature.step}
                      </h3>
                      <p>{feature.nav}</p>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ol>
        </div>
      </section>

      <section className="wrap section" aria-labelledby="product-title">
        <div className="section__head">
          <p className="kicker">In the product</p>
          <h2 id="product-title" className="barred">
            The office sees the round as it runs
          </h2>
          <p>
            Route RC-1002 while its driver works it: three stops done, one failed and a Ticket already open for it.
            Captured from Waste, signed in to {sampleCompany}, the sample company.
          </p>
        </div>
        <div className="ground ground--wide ground--forest">
          <ScreenShot screen={screens.route} />
        </div>
      </section>

      <section className="wrap section" aria-labelledby="record-title">
        <div className="section__head">
          <p className="kicker">Why Waste</p>
          <h2 id="record-title" className="barred">
            A record you can stand behind
          </h2>
        </div>
        <ul className="reasons">
          {guarantees.map((item) => (
            <li key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="wrap section crowd" id="people" aria-labelledby="people-title">
        <div>
          <p className="kicker">Who it&rsquo;s for</p>
          <h2 id="people-title" className="barred">
            Each person sees their part
          </h2>
          <p>The office, the driver, the resident and the hauler each get their own view of the same work.</p>
          <PillLink href="/contact">Book a walkthrough</PillLink>
        </div>
        <ul>
          {people.map((row) => (
            <li key={row.who}>
              <h3>{row.who}</h3>
              <p className="kicker">{row.where}</p>
              <p>{row.what}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
