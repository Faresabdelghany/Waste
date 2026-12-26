// The home page's Driver App example, drawn in markup because the native app
// has no capture here yet. What it shows is real: stop 5 of Route RC-1002 at
// the sample company, in the words the Driver App uses with no connection.
import type { ReactNode } from "react"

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

/** The Driver App on the next stop of Route RC-1002 while the phone has no connection. */
export function DriverPhoneExample() {
  return (
    <Frame label="Driver App" caption="Drawn, not captured: stop 5 of Route RC-1002 with no connection.">
      <div className="spec-phone">
        <p className="spec-phone__status">No connection. What you do is saved on this phone</p>
        <p className="spec-phone__count">Stop 5 of 8</p>
        <p className="spec-phone__place">BIN-91043</p>
        <p className="spec-phone__what">
          <span className="fraction fraction--residual">Residual</span> 140 L two-wheel bin, emptying
        </p>
        <div className="spec-phone__actions">
          <span className="spec-phone__button spec-phone__button--primary">Complete</span>
          <span className="spec-phone__button">Not done</span>
        </div>
      </div>
    </Frame>
  )
}
