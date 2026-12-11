import Link from "next/link"

export default function NotFound() {
  return (
    <section className="feature-head">
      <div className="wrap">
        <h1>This page is not on the round.</h1>
        <p className="feature-head__lede">The address may have changed, or the page was never here.</p>
        <p>
          <Link className="button" href="/">
            Go to the home page
          </Link>
        </p>
      </div>
    </section>
  )
}
