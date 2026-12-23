import type { ReactNode } from "react"

// The hero: a road seen from above with a Route drawn along it. The drawing
// and the photograph share one 3:2 frame and one crop, so the line stays on
// the road at every size. Decorative; the caption says what it shows.

const road =
  "M690 243C655 262 625 262 585 268C520 275 470 283 430 300C380 322 352 358 362 392C374 426 420 440 462 440C540 438 620 404 690 382C760 366 850 362 930 375C1020 390 1085 415 1135 452C1180 490 1198 540 1199 620L1196 800"
const ahead = "M497 82C455 95 445 130 490 144C540 156 600 140 650 146C700 158 732 190 722 222C716 236 704 240 690 243"

const stops = [
  { x: 1163, y: 478 },
  { x: 930, y: 375 },
  { x: 462, y: 440, exception: true },
  { x: 430, y: 300 },
]

const cards = [
  { time: "06:42", place: "Havnegade 12", detail: "240 L emptied, photo taken", status: "Done" },
  { time: "06:55", place: "Strandvej 3", detail: "Gate locked. Ticket opened", status: "Not collected", exception: true },
  { time: "07:04", place: "Strandvej 9", detail: "660 L emptied, photo taken", status: "Done" },
]

export function RoundHero({ children }: { children: ReactNode }) {
  return (
    <div className="round">
      <div className="round__frame">
      {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image optimiser; the two sizes are made by hand. */}
      <img
        src="/photos/round.webp"
        srcSet="/photos/round-small.webp 1100w, /photos/round.webp 2200w"
        sizes="(max-width: 48rem) 300vw, 135vw"
        width={2200}
        height={1467}
        alt=""
        fetchPriority="high"
      />
      <svg viewBox="0 0 1200 800" aria-hidden="true">
        <path className="round__ahead" d={ahead} />
        <path className="round__done" d={road} pathLength={1} />
        {stops.map((stop) => (
          <circle
            key={`${stop.x}`}
            className={stop.exception ? "round__stop round__stop--exception" : "round__stop"}
            cx={stop.x}
            cy={stop.y}
            r={9}
          />
        ))}
        <circle className="round__truck" cx={690} cy={243} r={11} />
      </svg>
      </div>
      <div className="round__copy">{children}</div>
      <div className="round__cards" aria-hidden="true">
        <p className="round__route">
          <strong>Residual, North</strong>
          <span>Rear loader 07</span>
        </p>
        {cards.slice(1).map((card) => (
          <div key={card.place} className="round__card">
            <p>
              <span>{card.time}</span>
              <span className={card.exception ? "status status--exception" : "status"}>{card.status}</span>
            </p>
            <strong>{card.place}</strong>
            <p>{card.detail}</p>
          </div>
        ))}
      </div>
      <p className="round__note">Example Route with sample data.</p>
    </div>
  )
}
