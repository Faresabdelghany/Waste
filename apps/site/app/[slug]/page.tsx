import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Pill } from "@/components/pill"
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

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const feature = featureBySlug((await params).slug)
  if (!feature) return {}
  return { title: feature.nav, description: feature.lede }
}

export default async function FeaturePage({ params }: PageProps) {
  const feature = featureBySlug((await params).slug)
  if (!feature) notFound()
  const next = features[(features.indexOf(feature) + 1) % features.length]

  return (
    <article>
      <header className="wrap hero__head hero__head--page">
        <div>
          <p className="kicker">{feature.nav}</p>
          <h1>{feature.title}</h1>
        </div>
        <div>
          <p>{feature.lede}</p>
          <Pill href="/contact" tone="ink">
            Book a walkthrough
          </Pill>
        </div>
      </header>

      <div className="wrap">
        <div className={`ground ground--wide ground--${feature.ground}`}>
          <div className={feature.screens.length > 1 ? "shots" : "shots shots--one"}>
            {feature.screens.map((screen, index) => (
              <ScreenShot key={screen.src} screen={screen} priority={index === 0} />
            ))}
          </div>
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
        <Pill href={`/${next.slug}`} tone="glass">
          Keep reading
        </Pill>
      </section>
    </article>
  )
}
