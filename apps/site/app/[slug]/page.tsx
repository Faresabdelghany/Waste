import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ScreenShot } from "@/components/screen-shot"
import { Specimen } from "@/components/specimens"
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
      <header className="feature-head">
        <div className="wrap feature-head__grid">
          <div>
            <p className="feature-head__kicker">{feature.nav}</p>
            <h1>{feature.title}</h1>
            <p className="feature-head__lede">{feature.lede}</p>
          </div>
          <Specimen name={feature.slug} />
        </div>
      </header>

      <section className="band band--tight" aria-label="What it does">
        <div className="wrap">
          <div className="points">
            {feature.sections.map((section) => (
              <section key={section.heading}>
                <h2>{section.heading}</h2>
                <p>{section.body}</p>
              </section>
            ))}
          </div>
        </div>
      </section>

      <section className="band band--tight band--deep" aria-labelledby="product-title">
        <div className="wrap">
          <h2 id="product-title" className="band__title">
            In the product
          </h2>
          <p className="band__lede">
            Captured from Waste itself, signed in to {sampleCompany}, the sample company every walkthrough uses.
          </p>
          <div className="shots">
            {feature.screens.map((screen) => (
              <ScreenShot key={screen.src} screen={screen} />
            ))}
          </div>
        </div>
      </section>

      <section className="band band--ink band--tight" aria-labelledby="terms-title">
        <div className="wrap terms">
          <div>
            <h2 id="terms-title" className="band__title">
              The words on this page
            </h2>
            <p>
              Waste uses one name for each thing, in the office, in the Driver App and on the Invoice. These are the
              ones this page relies on.
            </p>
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
        <div className="wrap closing__row">
          <h2>Next: {next.nav}</h2>
          <p>{next.summary}</p>
          <div className="closing__actions">
            <Link href={`/${next.slug}`} className="button">
              Read about {next.nav.toLowerCase()}
            </Link>
            <Link href="/contact" className="button button--quiet">
              Book a walkthrough
            </Link>
          </div>
        </div>
      </section>
    </article>
  )
}
