import { Pill } from "@/components/pill"

export default function NotFound() {
  return (
    <header className="wrap hero__head hero__head--page">
      <div>
        <p className="kicker">Not found</p>
        <h1>This page is not on the round.</h1>
      </div>
      <div>
        <p>The address may have changed, or the page was never here.</p>
        <Pill href="/" tone="ink">
          Go to the home page
        </Pill>
      </div>
    </header>
  )
}
