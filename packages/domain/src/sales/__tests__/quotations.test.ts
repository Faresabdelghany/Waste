import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  ACCEPTED_BEFORE_SENT,
  acceptanceRefusal,
  acceptedAfterExpiry,
  expiredOn,
  leadMoveOf,
  leadMoveRefusal,
  leadNotQuotable,
  lineBlocked,
  NO_LINES,
  priceDrift,
  quotationMoveOf,
  quotationMoveRefusal,
  quotationReading,
  quotationTotals,
  sendRefusal,
  START_NEEDED,
  VALIDITY_AHEAD,
  VALIDITY_NEEDED,
} from "../quotations"
import { LEAD_STATUSES, QUOTATION_STATUSES } from "../vocabulary"

describe("a lead's moves", () => {
  test("open is qualified or lost, a lost lead is reopened, and won comes only from the acceptance", () => {
    assert.equal(leadMoveOf("open", "qualify"), "qualified")
    assert.equal(leadMoveOf("qualified", "lose"), "lost")
    assert.equal(leadMoveOf("open", "lose"), "lost")
    assert.equal(leadMoveOf("lost", "reopen"), "open")
    assert.equal(leadMoveOf("qualified", "win"), "won")
    assert.equal(leadMoveOf("open", "win"), "won")
  })

  test("a won lead moves no more", () => {
    for (const command of ["qualify", "lose", "reopen", "win"] as const) assert.equal(leadMoveOf("won", command), null)
  })

  test("a refusal says where the lead stands and where the command takes one from", () => {
    assert.equal(leadMoveRefusal("Lead L-4", "won", "lose"), "Lead L-4 is won; lose takes one open or qualified")
    assert.equal(leadMoveOf("qualified", "qualify"), null)
  })

  test("a quotation is made for a lead being worked, and the sentence says how to go on", () => {
    assert.match(leadNotQuotable("Lead L-4", "won"), /new lead naming them/)
    assert.match(leadNotQuotable("Lead L-4", "lost"), /reopen it/)
  })

  test("every status is reachable or the start", () => {
    const reached = new Set<string>(["open"])
    for (const status of LEAD_STATUSES) for (const command of ["qualify", "lose", "reopen", "win"] as const) {
      const to = leadMoveOf(status, command)
      if (to !== null) reached.add(to)
    }
    assert.deepEqual([...reached].sort(), [...LEAD_STATUSES].sort())
  })
})

describe("a quotation's moves", () => {
  test("a draft is sent or withdrawn; a sent one is accepted, declined or withdrawn; the rest are final", () => {
    assert.equal(quotationMoveOf("draft", "send"), "sent")
    assert.equal(quotationMoveOf("draft", "withdraw"), "withdrawn")
    assert.equal(quotationMoveOf("draft", "accept"), null)
    assert.equal(quotationMoveOf("sent", "accept"), "accepted")
    assert.equal(quotationMoveOf("sent", "decline"), "declined")
    assert.equal(quotationMoveOf("sent", "withdraw"), "withdrawn")
    for (const status of ["accepted", "declined", "withdrawn"] as const) {
      for (const command of ["send", "decline", "withdraw", "accept"] as const) assert.equal(quotationMoveOf(status, command), null)
    }
    assert.ok(QUOTATION_STATUSES.includes("draft"))
  })

  test("a refusal names the statuses the command takes", () => {
    assert.equal(quotationMoveRefusal("Quotation Q-12", "accepted", "withdraw"), "Quotation Q-12 is accepted; withdraw takes one draft or sent")
  })
})

describe("a quotation's validity", () => {
  test("is half-open: the offer stands until the day before its first day out", () => {
    assert.equal(expiredOn({ validTo: "2027-01-01" }, "2026-12-31"), false)
    assert.equal(expiredOn({ validTo: "2027-01-01" }, "2027-01-01"), true)
  })

  test("is read beside a sent quotation's status, never stored as one", () => {
    assert.equal(quotationReading("sent", "2027-01-01", "2026-12-11"), "Sent · valid until 2027-01-01")
    assert.equal(quotationReading("sent", "2027-01-01", "2027-01-01"), "Sent · expired")
    assert.equal(quotationReading("draft", "2027-01-01", "2027-02-01"), "Draft")
    assert.equal(quotationReading("accepted", "2027-01-01", "2027-02-01"), "Accepted")
  })

  test("an acceptance falls from the day sent up to the day before the first day out", () => {
    const validity = { validFrom: "2026-12-01", validTo: "2027-01-01" }
    assert.equal(acceptanceRefusal(validity, "2026-12-01"), null)
    assert.equal(acceptanceRefusal(validity, "2026-12-31"), null)
    assert.equal(acceptanceRefusal(validity, "2026-11-30"), ACCEPTED_BEFORE_SENT)
    assert.equal(acceptanceRefusal(validity, "2027-01-01"), acceptedAfterExpiry("2027-01-01"))
  })
})

describe("a send", () => {
  const ready = { lines: [{ position: 1, blocked: false }], validTo: "2027-01-01", serviceStartsOn: "2027-01-01", today: "2026-12-11" }

  test("takes a draft with priced lines, a validity ahead of today and a start", () => {
    assert.equal(sendRefusal(ready), null)
  })

  test("is refused, at the field, for the first thing missing", () => {
    assert.deepEqual(sendRefusal({ ...ready, lines: [] }), { path: "lines", message: NO_LINES })
    assert.deepEqual(sendRefusal({ ...ready, lines: [{ position: 1, blocked: false }, { position: 2, blocked: true }] }), { path: "lines", message: lineBlocked(2) })
    assert.deepEqual(sendRefusal({ ...ready, validTo: null }), { path: "validTo", message: VALIDITY_NEEDED })
    assert.deepEqual(sendRefusal({ ...ready, validTo: "2026-12-11" }), { path: "validTo", message: VALIDITY_AHEAD })
    assert.deepEqual(sendRefusal({ ...ready, serviceStartsOn: null }), { path: "serviceStartsOn", message: START_NEEDED })
  })
})

describe("the price at the acceptance", () => {
  const quoted = { unitPriceMinor: 45000, vatPercent: 25, currency: "DKK" }

  test("stands where the engine prices the line as it was quoted", () => {
    assert.equal(priceDrift(1, quoted, { ...quoted }, "2027-01-01"), null)
  })

  test("refuses where the price, the rate or the currency moved, naming the line and both prices", () => {
    assert.equal(
      priceDrift(2, quoted, { ...quoted, unitPriceMinor: 48000 }, "2027-01-01"),
      "Line 2 was quoted at 450.00 DKK (25 % VAT) and is priced at 480.00 DKK (25 % VAT) on 2027-01-01; withdraw this quotation and quote again",
    )
    assert.match(priceDrift(2, quoted, { ...quoted, vatPercent: 12 }, "2027-01-01") ?? "", /12 % VAT/)
    assert.match(priceDrift(3, quoted, null, "2027-01-01") ?? "", /Line 3 has no price on 2027-01-01/)
  })
})

describe("a quotation's totals", () => {
  test("sum the priced lines' nets and VAT", () => {
    assert.deepEqual(quotationTotals([{ netMinor: 1000, vatMinor: 250 }, { netMinor: null, vatMinor: null }, { netMinor: 500, vatMinor: 125 }]), { netMinor: 1500, vatMinor: 375, grossMinor: 1875 })
    assert.deepEqual(quotationTotals([]), { netMinor: 0, vatMinor: 0, grossMinor: 0 })
  })
})
