import type { Screen } from "@/lib/screens"

/** One screen captured from the office app, framed on its ground. */
export function ScreenShot({ screen, priority = false }: { screen: Screen; priority?: boolean }) {
  return (
    <figure className="shot">
      <div className="shot__frame">
        {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image optimiser; the capture is sized already. */}
        <img
          src={screen.src}
          alt={screen.alt}
          width={1920}
          height={1200}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
        />
      </div>
      <figcaption>{screen.caption}</figcaption>
    </figure>
  )
}
