import Image from "next/image"
import type { Screen } from "@/lib/screens"

const size = { desktop: { width: 1920, height: 1200 }, phone: { width: 780, height: 1328 } }

/** One captured screen in a quiet frame: a browser bar for the web app, a phone body for the Driver App. */
export function ScreenShot({ screen, priority = false }: { screen: Screen; priority?: boolean }) {
  return (
    <figure className={`shot shot--${screen.kind}`}>
      <div className="shot__frame">
        {screen.kind === "desktop" && <span className="shot__bar" aria-hidden="true" />}
        <Image src={screen.src} alt={screen.alt} {...size[screen.kind]} priority={priority} sizes={screen.kind === "desktop" ? "(min-width: 80rem) 72rem, 100vw" : "20rem"} />
      </div>
      <figcaption>{screen.caption}</figcaption>
    </figure>
  )
}
