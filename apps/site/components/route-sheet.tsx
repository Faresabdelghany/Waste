// The hero: one Route of the demo company, its stops answered in order as the
// page loads. Decorative, so assistive technology gets one sentence instead of
// the rows, and reduced motion gets the finished sheet.

type Outcome = "done" | "exception" | "ahead"

interface Stop {
  time: string
  place: string
  detail: string
  outcome: Outcome
}

const stops: Stop[] = [
  { time: "06:30", place: "Depot Nordhavn", detail: "Session started", outcome: "done" },
  { time: "06:42", place: "Havnegade 12", detail: "240 L emptied, photo", outcome: "done" },
  { time: "06:47", place: "Havnegade 14", detail: "240 L emptied, photo", outcome: "done" },
  { time: "06:55", place: "Strandvej 3", detail: "Gate locked. Ticket opened", outcome: "exception" },
  { time: "07:04", place: "Strandvej 9", detail: "660 L emptied, three quarters full", outcome: "done" },
  { time: "07:15", place: "Møllestien 2", detail: "Next stop", outcome: "ahead" },
  { time: "11:20", place: "Unloading station", detail: "Weighed on arrival", outcome: "ahead" },
]

const outcomeLabel: Record<Outcome, string> = { done: "Done", exception: "Not collected", ahead: "Ahead" }

export function RouteSheet() {
  return (
    <figure className="sheet">
      <figcaption className="visually-hidden">
        An example route sheet: a residual waste route in Kystbyen with five stops answered, one of them a locked
        gate that opened a ticket, and two stops still ahead.
      </figcaption>
      <div className="sheet__panel" aria-hidden="true">
        <dl className="sheet__head">
          <div>
            <dt>Route</dt>
            <dd>Residual, North</dd>
          </div>
          <div>
            <dt>Service date</dt>
            <dd>Tue 12 January</dd>
          </div>
          <div>
            <dt>Vehicle</dt>
            <dd>Rear loader 07</dd>
          </div>
        </dl>
        <ol className="sheet__stops">
          {stops.map((stop, index) => (
            <li key={stop.place} className={`stop stop--${stop.outcome}`} style={{ "--i": index } as React.CSSProperties}>
              <span className="stop__time">{stop.time}</span>
              <span className="stop__mark" />
              <span className="stop__body">
                <span className="stop__place">{stop.place}</span>
                <span className="stop__detail">{stop.detail}</span>
              </span>
              <span className="stop__outcome">{outcomeLabel[stop.outcome]}</span>
            </li>
          ))}
        </ol>
        <p className="sheet__foot">Demo data from the sample company, Kystbyen Renovation.</p>
      </div>
    </figure>
  )
}
