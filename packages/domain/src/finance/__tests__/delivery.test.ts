// A document's delivery (#291 C16): the notice it is, the values its
// template fills in the project's language, the payer's address it goes to,
// how a delivery stands, and when the office may send it again.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { MESSAGE_STATUSES } from "../../messaging/vocabulary"
import { NOTICE_VALUES } from "../../notifications/notices"
import { billingContactOf, deliveryNoticeOf, deliveryStatusOf, deliveryValues, notSetUp, resendRefusal, stillSending, type DeliveryContact } from "../delivery"

describe("a document's e-mail", () => {
  test("is the invoice's notice or the credit note's", () => {
    assert.equal(deliveryNoticeOf("invoice"), "invoice-issued")
    assert.equal(deliveryNoticeOf("credit-note"), "credit-note-issued")
  })

  test("fills its label, its gross with the currency and an invoice's due day, in the project's language, and exactly the values its notice promises", () => {
    const invoice = { kind: "invoice" as const, label: "INV-1000", grossMinor: 123450, currency: "DKK", dueOn: "2026-12-31" }
    assert.deepEqual(deliveryValues(invoice, "da"), { invoiceNumber: "INV-1000", invoiceAmount: "1.234,50 DKK", dueDate: "31.12.2026" })
    assert.deepEqual(deliveryValues(invoice, "en"), { invoiceNumber: "INV-1000", invoiceAmount: "1,234.50 DKK", dueDate: "31 December 2026" })
    const credit = { kind: "credit-note" as const, label: "CN-1001", grossMinor: -50000, currency: "DKK", dueOn: "2026-12-01" }
    assert.deepEqual(deliveryValues(credit, "da"), { invoiceNumber: "CN-1001", invoiceAmount: "-500,00 DKK" }, "a credit note is due on issue and says no due day")
    assert.deepEqual(Object.keys(deliveryValues(invoice, "da")).sort(), [...NOTICE_VALUES["invoice-issued"]].sort())
    assert.deepEqual(Object.keys(deliveryValues(credit, "da")).sort(), [...NOTICE_VALUES["credit-note-issued"]].sort())
  })

  test("goes to the oldest active billing contact with an e-mail address, and to the customer's own address where there is none", () => {
    const contact = (id: string, over: Partial<DeliveryContact> = {}): DeliveryContact => ({ id, role: "billing", status: "active", email: `${id}@example.test`, ...over })
    assert.equal(billingContactOf([]), null)
    assert.equal(billingContactOf([contact("c3"), contact("c2")]), "c2")
    assert.equal(billingContactOf([contact("c1", { role: "primary" }), contact("c2", { status: "inactive" }), contact("c3", { email: null })]), null, "a primary contact, one who left and one with a phone alone are not the billing address")
  })
})

describe("a delivery", () => {
  test("is sending while its message is queued, sent once it is, and failed when it failed, was withheld or was never queued", () => {
    assert.deepEqual(
      MESSAGE_STATUSES.map((status) => [status, deliveryStatusOf(status)]),
      [
        ["queued", "sending"],
        ["sent", "sent"],
        ["failed", "failed"],
        ["withheld", "failed"],
      ],
    )
    assert.equal(deliveryStatusOf(null), "failed")
  })

  test("is sent again at any time but while one is still being sent", () => {
    assert.equal(resendRefusal("INV-1000", null), null, "never delivered")
    assert.equal(resendRefusal("INV-1000", "sent"), null)
    assert.equal(resendRefusal("INV-1000", "failed"), null)
    assert.equal(resendRefusal("INV-1000", "sending"), stillSending("INV-1000"))
    assert.match(notSetUp("credit-note-issued"), /e-mails no credit notes: map Credit note issued to a billing template/)
  })
})
