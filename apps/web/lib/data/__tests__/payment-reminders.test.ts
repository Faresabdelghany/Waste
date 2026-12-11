import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { DunningPolicyPut } from "@waste/contracts/dunning"
import { NAME_A_FEE_PRODUCT, noFeeIn, REMINDER_FEE_CAPS, stepTooSoon } from "@waste/domain/finance/dunning"

import { feeCapSentence, feeProductOptions, isRemindersRefusal, mayAddRow, nextRow, PICK_A_TEMPLATE, reminderTemplateOptions, remindersBodyOf, remindersMissing, remindersDraftOf, remindersLine } from "../payment-reminders"

const PROJECT = "01a0d3a5-e5e0-7000-8000-000000000001"
const TEMPLATE = "01a0d3a5-e5e0-7000-8000-000000000002"
const PRODUCT = "01a0d3a5-e5e0-7000-8000-000000000003"

const template = (id: string, purpose: "service" | "billing", status: "active" | "inactive", body = "Owed: {{amountOwed}}") =>
  ({ id, createdAt: "", updatedAt: "", projectId: PROJECT, name: id, purpose, channel: "email", subject: "Reminder: {{invoiceNumber}}", body, status }) as const

const product = (id: string, projectId: string, status: "active" | "draft", vatPercent: number | null) => ({ id, projectId, status, vatPercent }) as Parameters<typeof feeProductOptions>[0][number]

describe("Settings › Finance & invoicing's payment reminders (#291 C17)", () => {
  test("offers only the active billing templates whose placeholders a reminder fills, and the project's active products at 0 % VAT", () => {
    const templates = [template("a", "billing", "active"), template("b", "service", "active"), template("c", "billing", "inactive"), template("d", "billing", "active", "We come on {{collectionDate}}")]
    assert.deepEqual(reminderTemplateOptions(templates).map((row) => row.id), ["a"])
    const products = [product("fee", PROJECT, "active", 0), product("taxed", PROJECT, "active", 25), product("draft", PROJECT, "draft", 0), product("other", "elsewhere", "active", 0), product("none", PROJECT, "active", null)]
    assert.deepEqual(feeProductOptions(products, PROJECT).map((row) => row.id), ["fee"])
  })

  test("reads a policy into the form and sends back a body the API takes, the fee in minor units", () => {
    const draft = remindersDraftOf({ projectId: PROJECT, appliesFrom: "2026-12-01", feeProductId: PRODUCT, steps: [{ position: 1, daysOverdue: 7, templateId: TEMPLATE, feeMinor: 0 }, { position: 2, daysOverdue: 17, templateId: TEMPLATE, feeMinor: 10_000 }], feeCap: REMINDER_FEE_CAPS.DKK }, "DKK")
    assert.deepEqual(draft.rows, [
      { daysOverdue: "7", templateId: TEMPLATE, fee: "0.00" },
      { daysOverdue: "17", templateId: TEMPLATE, fee: "100.00" },
    ])
    const body = remindersBodyOf(draft, "DKK")
    assert.deepEqual(body, { steps: [{ daysOverdue: 7, templateId: TEMPLATE, feeMinor: 0 }, { daysOverdue: 17, templateId: TEMPLATE, feeMinor: 10_000 }], feeProductId: PRODUCT })
    assert.equal(DunningPolicyPut.safeParse(body).success, true)
    assert.deepEqual(remindersBodyOf({ rows: [], feeProductId: "" }, "DKK"), { steps: [], feeProductId: null }, "no steps is off")
  })

  test("refuses by path what the API would: the days, a missing template, an amount, the spacing, the cap and a fee without a product", () => {
    const row = { daysOverdue: "7", templateId: TEMPLATE, fee: "0" }
    const refused = (rows: (typeof row)[], feeProductId = PRODUCT, currency = "DKK") => {
      const body = remindersBodyOf({ rows, feeProductId }, currency)
      assert.ok(isRemindersRefusal(body))
      return body
    }
    assert.deepEqual(Object.keys(refused([{ ...row, daysOverdue: "0" }, { ...row, templateId: "", fee: "abc" }])), ["steps.0.daysOverdue", "steps.1.templateId", "steps.1.feeMinor"])
    assert.equal(refused([{ ...row, templateId: "" }])["steps.0.templateId"], PICK_A_TEMPLATE)
    assert.equal(refused([row, { ...row, daysOverdue: "12" }])["steps.1.daysOverdue"], stepTooSoon(10))
    assert.match(refused([{ ...row, fee: "100.01" }])["steps.0.feeMinor"], /Renteloven § 9 b/)
    assert.equal(refused([{ ...row, fee: "1" }], "")["feeProductId"], NAME_A_FEE_PRODUCT)
    assert.equal(refused([{ ...row, fee: "1" }], PRODUCT, "EGP")["steps.0.feeMinor"], noFeeIn("EGP"))
  })

  test("adds a step ten days after the last, up to three", () => {
    const rows = [{ daysOverdue: "7", templateId: TEMPLATE, fee: "0" }]
    assert.deepEqual(nextRow(rows, TEMPLATE), { daysOverdue: "17", templateId: TEMPLATE, fee: "0" })
    assert.deepEqual(nextRow([], TEMPLATE).daysOverdue, "7")
    assert.equal(mayAddRow([...rows, ...rows]), true)
    assert.equal(mayAddRow([...rows, ...rows, ...rows]), false)
  })

  test("says the cap and the policy in a line", () => {
    assert.match(feeCapSentence(REMINDER_FEE_CAPS.DKK, "DKK"), /at most .*100.* on at most 3 reminders .* 10 days apart \(Renteloven § 9 b, stk\. 2\)/)
    assert.equal(feeCapSentence(null, "EGP"), "No reminder fee may be charged in EGP: no legal cap for it is known here.")
    assert.equal(remindersLine({ projectId: PROJECT, appliesFrom: null, feeProductId: null, steps: [], feeCap: null }, "DKK"), "Off: no reminder is sent and no fee charged.")
    assert.match(remindersLine({ projectId: PROJECT, appliesFrom: "2026-12-01", feeProductId: PRODUCT, steps: [{ position: 1, daysOverdue: 7, templateId: TEMPLATE, feeMinor: 0 }, { position: 2, daysOverdue: 17, templateId: TEMPLATE, feeMinor: 10_000 }], feeCap: null }, "DKK"), /^2 reminders past the due day: 7 days, 17 days \(.*100.*\); invoices due from 2026-12-01\.$/)
  })
})

describe("what a project lacks for its reminders", () => {
  test("says plainly that reminders can't be turned on without a billing template, and links to where one is added", () => {
    const [template, ...rest] = remindersMissing("Copenhagen Central", 0, 1)
    assert.equal(rest.length, 0)
    assert.equal(template?.key, "template")
    assert.match(template?.sentence ?? "", /^Reminders can't be turned on for Copenhagen Central yet: it has no active billing message template/)
    assert.equal(template?.where, "Open Message templates")
    assert.match(template?.href ?? "", /^\/settings\?pane=message-templates/)
  })

  test("names the 0 % VAT product a fee needs, and nothing once both are there", () => {
    const missing = remindersMissing("Copenhagen Central", 2, 0)
    assert.deepEqual(missing.map((item) => item.key), ["fee-product"])
    assert.match(missing[0]?.sentence ?? "", /0 % VAT/)
    assert.match(missing[0]?.href ?? "", /^\/settings\?pane=commercial-products/)
    assert.deepEqual(remindersMissing("Copenhagen Central", 1, 1), [])
    // No fee may be charged where no legal cap is known (EGP), so no fee product is asked for.
    assert.deepEqual(remindersMissing("Cairo Operations", 1, 0, false), [])
  })
})
