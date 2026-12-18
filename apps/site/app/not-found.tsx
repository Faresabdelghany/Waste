import { PillLink } from "@/components/pill-link"

export default function NotFound() {
  return (
    <section className="wrap contact">
      <div>
        <h1>This page is not on the round.</h1>
        <p>The address may have changed, or the page was never here.</p>
        <PillLink href="/">Go to the home page</PillLink>
      </div>
    </section>
  )
}
