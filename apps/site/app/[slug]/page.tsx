import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { PillLink } from "@/components/pill-link"
import { ScreenShot } from "@/components/screen-shot"
import { featureBySlug, features } from "@/lib/features"
import { sampleCompany } from "@/lib/screens"

export const dynamicParams = false

export function generateStaticParams() {
  return features.map((feature) => ({ slug: feature.slug }))
}

interface PageProps {
  params: Promise<{ slug: string }>
}

const grounds = ["forest", "clay", "stone"]

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const feature = featureBySlug((await params).slug)
  if (!feature) return {}
  return { title: feature.nav, description: feature.lede }
}

export default async function FeaturePage({ params }: PageProps) {
  const feature = featureBySlug((await params).slug)
  if (!feature) notFound()
  const index = features.indexOf(feature)
  const next = features[(index + 1) % features.length]

  return (
    <article>
      <header className="wrap hero__head hero__head--page">
        <div>
          <p className="kicker">{feature.nav}</p>
          <h1>{feature.title}</h1>
        </div>
        <div>
          <p>{feature.lede}</p>
          <PillLink href="/contact">Book a walkthrough</PillLink>
        </div>
      </header>

      <div className="wrap">
        <div className={`ground ground--wide ground--${grounds[index % grounds.length]}`}>
          <ScreenShot screen={feature.screen} priority />
        </div>
        <p className="note">Captured from Waste, signed in to {sampleCompany}, the sample company every walkthrough uses.</p>
      </div>

      <section className="wrap section" aria-label="What it does">
        <div className="points">
          {feature.sections.map((section) => (
            <section key={section.heading}>
              <h2>{section.heading}</h2>
              <p>{section.body}</p>
            </section>
          ))}
        </div>
      </section>

      <section className="bone" aria-labelledby="terms-title">
        <div className="wrap terms">
          <div>
            <h2 id="terms-title">The words on this page</h2>
            <p>Waste uses one name for each thing, in the office, in the Driver App and on the Invoice.</p>
          </div>
          <dl>
            {feature.terms.map((entry) => (
              <div key={entry.term}>
                <dt>{entry.term}</dt>
                <dd>{entry.meaning}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="closing">
        <p className="kicker">Next</p>
        <h2>{next.nav}</h2>
        <p>{next.summary}</p>
        <PillLink href={`/${next.slug}`} tone="glass">
          Keep reading
        </PillLink>
      </section>
    </article>
  )
}
