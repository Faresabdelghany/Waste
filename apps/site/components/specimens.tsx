// The home page's Driver App example, drawn in markup rather than captured.
// Every value is invented for the sample company; the caption says so. The
// feature pages show screens captured from the office app (lib/screens.ts).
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

function Fraction({ kind, children }: { kind: "residual" | "organic" | "paper" | "garden"; children: ReactNode }) {
  return <span className={`fraction fraction--${kind}`}>{children}</span>
}

/** The Driver App on a stop while the phone has no signal: an example, since the native app has no capture here yet. */
export function DriverPhoneExample() {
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
