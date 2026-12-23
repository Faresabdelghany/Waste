import Image from "next/image"
import Link from "next/link"
import { Arrow, Pill } from "@/components/pill"
import { ScreenShot } from "@/components/screen-shot"
import { featureBySlug, lifecycle } from "@/lib/features"
import { sampleCompany, screens } from "@/lib/screens"

const audiences = ["Municipalities", "Municipal companies", "Haulers", "Recycling centres"]

const reasons = [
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

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="round">
          <div className="round__frame">
            <Image
              src="/photos/round.webp"
              width={2200}
              height={1467}
              alt=""
              priority
              sizes="(max-width: 48rem) 300vw, 135vw"
            />
            {/* The round drawn over the road: done in lime, still ahead dashed, one stop an exception. */}
            <svg viewBox="0 0 1200 800" aria-hidden="true">
              <path
                className="round__ahead"
                d="M497 82C455 95 445 130 490 144C540 156 600 140 650 146C700 158 732 190 722 222C716 236 704 240 690 243"
              />
              <path
                className="round__done"
                d="M690 243C655 262 625 262 585 268C520 275 470 283 430 300C380 322 352 358 362 392C374 426 420 440 462 440C540 438 620 404 690 382C760 366 850 362 930 375C1020 390 1085 415 1135 452C1180 490 1198 540 1199 620L1196 800"
                pathLength={1}
              />
              <circle className="round__stop" cx="1163" cy="478" r="9" />
              <circle className="round__stop" cx="930" cy="375" r="9" />
              <circle className="round__stop round__stop--exception" cx="462" cy="440" r="9" />
              <circle className="round__stop" cx="430" cy="300" r="9" />
              <circle className="round__truck" cx="690" cy="243" r="11" />
            </svg>
          </div>
          <div className="round__copy">
            <h1>Plan the round. Run the day. Bill what happened.</h1>
            <p>One operations platform for waste and recycling, for municipalities and the haulers who serve them.</p>
            <Pill href="/contact" tone="lime">
              Book a walkthrough
            </Pill>
          </div>
          <div className="round__cards" aria-hidden="true">
            <p className="round__route">
              <strong>Residual, North</strong>
              <span>Rear loader 07</span>
            </p>
            <div className="round__card">
              <p>
                <span>06:55</span>
                <span className="status status--exception">Not collected</span>
              </p>
              <strong>Strandvej 3</strong>
              <p>Gate locked. Ticket opened</p>
            </div>
            <div className="round__card">
              <p>
                <span>07:04</span>
                <span className="status">Done</span>
              </p>
              <strong>Strandvej 9</strong>
              <p>660 L emptied, photo taken</p>
            </div>
          </div>
          <p className="round__note">Example Route with sample data.</p>
        </div>
      </section>

      <ul className="wrap audiences" aria-label="Made for">
        {audiences.map((audience) => (
          <li key={audience}>{audience}</li>
        ))}
      </ul>

      <section className="wrap section about" id="about" aria-labelledby="about-title">
        <div>
          <p className="kicker">About us</p>
          <h2 id="about-title" className="barred">
            Meet Waste: one record for the whole service
          </h2>
          <p>
            Planning, dispatch, the driver&rsquo;s day, tickets, weighing and billing share one record. Nothing is typed
            twice, and nothing is lost between the office and the road.
          </p>
          <p>When someone asks what happened on a street six months ago, the answer is there.</p>
          <Pill href="/customers" tone="ink">
            Learn more
          </Pill>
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
            <Link className="scene scene--forest" href="/execution">
              <h3>Collection day</h3>
              <p>Dispatch the Route, follow the driver and keep proof of every Pickup.</p>
              <span className="pill pill--glass">
                Learn more
                <Arrow />
              </span>
            </Link>
            <Link className="tile tile--forest" href="/planning">
              <p>One Route Scheme generates every day&rsquo;s Routes.</p>
              <h3>Plan the round once</h3>
              <Arrow />
            </Link>
            <Link className="tile tile--ink" href="/billing">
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
            The Driver App shows each driver their own Routes and nothing else. Every action waits safely on the phone
            until the signal returns, and is applied once, in order.
          </p>
          <Link className="text-link" href="/execution">
            Learn more
          </Link>
        </div>
        <div className="phone">
          <ScreenShot screen={screens.driverRoute} />
        </div>
      </section>

      <section className="dark" id="lifecycle" aria-labelledby="lifecycle-title">
        <div className="wrap dark__row">
          <div>
            <p className="kicker">How it works</p>
            <h2 id="lifecycle-title">From the Agreement to the Invoice</h2>
            <p>Six steps, one after the other, all on the same record.</p>
          </div>
          {/* The rail scrolls sideways on small screens, so it takes focus for the keyboard. */}
          <ol className="rail" tabIndex={0} aria-label="The six steps">
            {lifecycle.map((slug, index) => {
              const feature = featureBySlug(slug)
              if (!feature) return null
              return (
                <li key={slug}>
                  <Link className={`step step--${index + 1}`} href={`/${feature.slug}`}>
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
            The office and the cab, on the same route
          </h2>
          <p>
            Route RC-1002 as the office follows it and as the driver works it. When the driver failed stop 3, the office
            saw it at once and a Ticket was opened for it. Captured from Waste, signed in to {sampleCompany}, the sample
            company.
          </p>
        </div>
        <div className="ground ground--forest">
          <div className="shots shots--pair">
            <ScreenShot screen={screens.route} />
            <ScreenShot screen={screens.driverStops} />
          </div>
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
          {reasons.map((reason) => (
            <li key={reason.title}>
              <h3>{reason.title}</h3>
              <p>{reason.body}</p>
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
          <Pill href="/contact" tone="ink">
            Book a walkthrough
          </Pill>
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
