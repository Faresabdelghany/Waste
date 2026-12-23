// One small example per feature page, drawn in markup rather than captured
// from the app, so it stays sharp at any size and needs no image request.
// Every value is invented for the sample company; each caption says so.
import type { ReactNode } from "react"
import type { SpecimenKey } from "@/lib/features"

function Frame({ label, caption, children }: { label: string; caption: string; children: ReactNode }) {
  return (
    <figure className="spec">
      <div className="spec__panel">
        <p className="spec__label">{label}</p>
        {children}
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  )
}

function Fraction({ kind, children }: { kind: "residual" | "organic" | "paper" | "garden"; children: ReactNode }) {
  return <span className={`fraction fraction--${kind}`}>{children}</span>
}

function PlanningSpecimen() {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
  return (
    <Frame label="Route Scheme: Kystbyen North" caption="Example: two weeks of one scheme, with a holiday on the second Thursday.">
      <table className="spec-week">
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Week</span>
            </th>
            {days.map((day) => (
              <th key={day} scope="col">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Week 1</th>
            <td>
              <Fraction kind="paper">Paper</Fraction>
            </td>
            <td>
              <Fraction kind="residual">Residual</Fraction>
            </td>
            <td />
            <td>
              <Fraction kind="organic">Organic</Fraction>
            </td>
            <td>
              <Fraction kind="garden">Garden</Fraction>
            </td>
          </tr>
          <tr>
            <th scope="row">Week 2</th>
            <td />
            <td>
              <Fraction kind="residual">Residual</Fraction>
            </td>
            <td />
            <td className="spec-week__holiday">Holiday</td>
            <td>
              <Fraction kind="organic">Organic</Fraction>
              <small>moved from Thursday</small>
            </td>
          </tr>
        </tbody>
      </table>
      {/* On a narrow screen the cells keep only the bin dot, and this names the colours. */}
      <p className="spec-week__legend" aria-hidden="true">
        <Fraction kind="paper">Paper</Fraction>
        <Fraction kind="residual">Residual</Fraction>
        <Fraction kind="organic">Organic</Fraction>
        <Fraction kind="garden">Garden</Fraction>
      </p>
    </Frame>
  )
}

function ExecutionSpecimen() {
  return (
    <Frame label="Driver App" caption="Example: a stop on the driver's screen while the device has no signal.">
      <div className="spec-phone">
        <p className="spec-phone__status">No signal. 3 actions queued on this device</p>
        <p className="spec-phone__count">Stop 4 of 38</p>
        <p className="spec-phone__place">Strandvej 3</p>
        <p className="spec-phone__what">
          <Fraction kind="residual">Residual</Fraction> 240 L, by the gate
        </p>
        <div className="spec-phone__actions">
          <span className="spec-phone__button spec-phone__button--primary">Emptied</span>
          <span className="spec-phone__button">Not collected</span>
        </div>
        <p className="spec-phone__hint">Add a photo as Proof of Service</p>
      </div>
    </Frame>
  )
}

function ResourcesSpecimen() {
  const movements = [
    ["3 Mar", "Receipt", "Warehouse Nordhavn"],
    ["18 Mar", "Issue", "Havnegade 12, residual"],
    ["2 Sep", "Return", "Warehouse Nordhavn, cracked lid"],
    ["9 Sep", "Issue", "Møllestien 2, residual"],
  ]
  return (
    <Frame label="Container C-10482, 240 L" caption="Example: a container's Stock Movements, and the state read from them.">
      <ol className="spec-ledger">
        {movements.map(([date, kind, where]) => (
          <li key={date}>
            <span>{date}</span>
            <strong>{kind}</strong>
            <span>{where}</span>
          </li>
        ))}
      </ol>
      <p className="spec__result">
        State today <strong>In service</strong>
      </p>
    </Frame>
  )
}

function ResolutionSpecimen() {
  const events = [
    ["06:55", "Opened from a Pickup: gate locked"],
    ["07:10", "Waiting with Customer service"],
    ["08:32", "Assigned. Customer asked to leave the gate open"],
    ["Wed", "Re-collection on Route Residual, North"],
  ]
  return (
    <Frame label="Ticket: Missed collection" caption="Example: a Ticket opened by a failed Pickup, with its due date and history.">
      <dl className="spec-facts">
        <div>
          <dt>Property</dt>
          <dd>Strandvej 3</dd>
        </div>
        <div>
          <dt>Team</dt>
          <dd>Customer service</dd>
        </div>
        <div>
          <dt>Due</dt>
          <dd>Thursday 12:00</dd>
        </div>
      </dl>
      <ol className="spec-ledger spec-ledger--two">
        {events.map(([when, what]) => (
          <li key={when}>
            <span>{when}</span>
            <span>{what}</span>
          </li>
        ))}
      </ol>
    </Frame>
  )
}

function BillingSpecimen() {
  const lines = [
    ["Residual 240 L, fortnightly", "Subscription, January", "186.00"],
    ["Skip hire, 22 days", "31 days on site, 9 Free Days", "1,430.00"],
    ["Mixed waste, 2.4 t", "Unload weight approved 14 Jan", "2,880.00"],
  ]
  return (
    <Frame label="Invoice preview" caption="Example: invoice lines, each with the record it was charged from. Amounts in DKK.">
      <table className="spec-lines">
        <thead>
          <tr>
            <th scope="col">Line</th>
            <th scope="col">Charged from</th>
            <th scope="col" className="num">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map(([line, from, amount]) => (
            <tr key={line}>
              <td>{line}</td>
              <td>{from}</td>
              <td className="num">{amount}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={2}>
              Total before tax
            </th>
            <td className="num">4,496.00</td>
          </tr>
        </tfoot>
      </table>
    </Frame>
  )
}

function CustomersSpecimen() {
  return (
    <Frame label="Collection days for Havnegade 12" caption="Example: what a resident sees on a Published Project's calendar.">
      <ul className="spec-days">
        <li>
          <span>Tue 12 Jan</span>
          <Fraction kind="residual">Residual</Fraction>
        </li>
        <li>
          <span>Thu 14 Jan</span>
          <Fraction kind="organic">Organic</Fraction>
        </li>
        <li>
          <span>Mon 18 Jan</span>
          <Fraction kind="paper">Paper</Fraction>
        </li>
        <li>
          <span>Fri 29 Jan</span>
          <span>
            <Fraction kind="organic">Organic</Fraction>
            <small>moved from Thursday, a holiday</small>
          </span>
        </li>
      </ul>
      <p className="spec__result">Subscribe to this calendar</p>
    </Frame>
  )
}

const specimens: Record<SpecimenKey, () => ReactNode> = {
  planning: PlanningSpecimen,
  execution: ExecutionSpecimen,
  resources: ResourcesSpecimen,
  resolution: ResolutionSpecimen,
  billing: BillingSpecimen,
  customers: CustomersSpecimen,
}

export function Specimen({ name }: { name: SpecimenKey }) {
  const Component = specimens[name]
  return <Component />
}
