// A row's history as the details sheet reads it (#291): the API's audit log
// grouped by the request that made each change, newest first, each entry
// saying who, when and why, and what moved — the row's own columns, and the
// rows of its sets added, changed or removed — in words, a reference named by
// the row it points at.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { AuditEvent } from "@waste/contracts/audit"

import { fieldIdOf, historyEntriesOf, historyFieldsOf } from "../audit-history"
import { INSPECTION_FORM } from "../inspections"

const AGREEMENT = "0199a000-0000-7000-8000-000000000001"
const CUSTOMER = "0199a000-0000-7000-8000-000000000002"
const OTHER_CUSTOMER = "0199a000-0000-7000-8000-000000000003"
const SUBSCRIPTION = "0199a000-0000-7000-8000-000000000004"
const PRODUCT = "0199a000-0000-7000-8000-000000000005"
const TESTER = { id: "0199a000-0000-7000-8000-0000000000aa", fullName: "Mette Holm" }

let sequence = 0
function event(overrides: Partial<AuditEvent>): AuditEvent {
  sequence += 1
  return {
    id: `0199a000-0000-7000-8000-${String(sequence).padStart(12, "0")}`,
    recordedAt: "2026-10-24T08:30:00.000Z",
    projectId: null,
    table: "agreement",
    rowId: AGREEMENT,
    parentTable: null,
    parentId: null,
    action: "update",
    changed: {},
    actor: TESTER,
    reason: null,
    transactionId: "1",
    ...overrides,
  }
}

const names = new Map([
  [CUSTOMER, "Østerbro Boligselskab"],
  [OTHER_CUSTOMER, "Nordhavn Ejendomme"],
  [PRODUCT, "240 L bin emptying"],
])
const subject = { table: "agreement", rowId: AGREEMENT } as const
const read = (events: AuditEvent[]) => historyEntriesOf(events, subject, { nameOf: (id) => names.get(id), when: (at) => `at ${at.slice(11, 16)}` })

describe("a row's history", () => {
  test("the row's own change says the columns that moved, before and after, by whom, when and why", () => {
    const [entry] = read([event({ changed: { status: ["draft", "active"], billing_cadence: ["monthly", "quarterly"] }, reason: "Signed by the board", transactionId: "7" })])
    assert.deepEqual(entry, {
      key: "7",
      when: "at 08:30",
      who: "Mette Holm",
      reason: "Signed by the board",
      lines: [
        {
          what: "Changed",
          changes: [
            { label: "Status", before: "Draft", after: "Active" },
            { label: "Billing cadence", before: "Monthly", after: "Quarterly" },
          ],
        },
      ],
    })
  })

  test("a reference is named by the row it points at, an unknown one as unnamed — never its id —, and a cleared value is null", () => {
    const [entry] = read([
      event({ changed: { payer_customer_id: [CUSTOMER, OTHER_CUSTOMER], price_list_id: ["0199a000-0000-7000-8000-0000000000ff", null], valid_to: ["2027-01-01", null] } }),
    ])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Payer customer", before: "Østerbro Boligselskab", after: "Nordhavn Ejendomme" },
      { label: "Price list", before: "Unnamed", after: null },
      { label: "Valid to", before: "2026-12-31", after: null },
    ])
  })

  test("a period's end is its last day in, as the record's facts say it, never the log's first day out", () => {
    const [entry] = read([event({ changed: { valid_from: ["2026-11-01", "2026-11-01"], valid_to: [null, "2027-02-01"] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Valid from", before: "2026-11-01", after: "2026-11-01" },
      { label: "Valid to", before: null, after: "2027-01-31" },
    ])
  })

  test("the row's create and delete are said alone, without the values they wrote or removed", () => {
    const entries = read([event({ action: "delete", changed: { number: ["AGR-1", null] }, transactionId: "9" }), event({ action: "insert", changed: { number: [null, "AGR-1"] }, transactionId: "2" })])
    assert.deepEqual(
      entries.map((entry) => entry.lines),
      [[{ what: "Deleted", changes: [] }], [{ what: "Created", changes: [] }]],
    )
  })

  test("a set's row is added, changed or removed by its table's name, its values shown and the column naming the row left out", () => {
    const set = { table: "subscription", rowId: SUBSCRIPTION, parentTable: "agreement", parentId: AGREEMENT }
    const [added] = read([event({ ...set, action: "insert", changed: { agreement_id: [null, AGREEMENT], product_id: [null, PRODUCT], quantity: [null, 2] } })])
    assert.deepEqual(added.lines, [
      {
        what: "Added subscription",
        changes: [
          { label: "Product", before: null, after: "240 L bin emptying" },
          { label: "Quantity", before: null, after: "2" },
        ],
      },
    ])
    const [removed] = read([event({ ...set, action: "delete", changed: { agreement_id: [AGREEMENT, null], quantity: [2, null] } })])
    assert.deepEqual(removed.lines, [{ what: "Removed subscription", changes: [{ label: "Quantity", before: "2", after: null }] }])
    const [changed] = read([event({ ...set, table: "role_grant", action: "update", changed: { is_allowed: [false, true] } })])
    assert.deepEqual(changed.lines, [{ what: "Changed role grant", changes: [{ label: "Is allowed", before: "No", after: "Yes" }] }])
  })

  test("one request's changes are one entry, in the order the log answered them; entries stay newest first", () => {
    const entries = read([
      event({ transactionId: "12", changed: { status: ["active", "inactive"] } }),
      event({ transactionId: "11", table: "subscription", rowId: SUBSCRIPTION, parentTable: "agreement", parentId: AGREEMENT, action: "insert", changed: { quantity: [null, 1] } }),
      event({ transactionId: "11", changed: { notes: ["", "Two bins"] } }),
    ])
    assert.deepEqual(
      entries.map((entry) => [entry.key, entry.lines.map((line) => line.what)]),
      [
        ["12", ["Changed"]],
        ["11", ["Added subscription", "Changed"]],
      ],
    )
  })

  test("a change with no person is the system's, and one by an account no longer here says so", () => {
    const entries = read([event({ actor: null, transactionId: "3" }), event({ actor: { id: TESTER.id, fullName: "" }, transactionId: "4" })])
    assert.deepEqual(
      entries.map((entry) => entry.who),
      ["System", "A removed account"],
    )
  })

  test("a value that is not text is shown as the wire's JSON", () => {
    const [entry] = read([event({ changed: { weekdays: [["mon"], ["mon", "thu"]], location: [null, { type: "Point", coordinates: [12.5, 55.7] }] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Weekdays", before: '["mon"]', after: '["mon","thu"]' },
      { label: "Location", before: null, after: '{"type":"Point","coordinates":[12.5,55.7]}' },
    ])
  })

  test("an instant is said on the project's clock as the entry's own time, never the log's UTC spelling; a bare day stays as it is", () => {
    const [entry] = read([event({ changed: { closed_at: [null, "2026-12-11T16:08:41.706+00:00"], status: ["open", "closed"], valid_from: ["2026-12-01", "2026-12-15"] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Closed at", before: null, after: "at 16:08" },
      { label: "Status", before: "Open", after: "Closed" },
      { label: "Valid from", before: "2026-12-01", after: "2026-12-15" },
    ])
  })
})

describe("no value in the wire's spelling", () => {
  test("an amount in minor units reads as money in the event's currency, labelled without the unit; two digits where the currency is not known", () => {
    const priceRow = { table: "price_list_row", rowId: AGREEMENT } as const
    const changed: AuditEvent["changed"] = { unit_price_minor: [12345, 13000], quantity: [1, 2] }
    const [inDkk] = historyEntriesOf([event({ table: "price_list_row", changed })], priceRow, { nameOf: () => undefined, when: (at) => at, currencyOf: () => "DKK" })
    assert.deepEqual(inDkk.lines[0].changes, [
      { label: "Unit price", before: "DKK 123.45", after: "DKK 130.00" },
      { label: "Quantity", before: "1", after: "2" },
    ])
    const [unknown] = historyEntriesOf([event({ table: "price_list_row", changed })], priceRow, { nameOf: () => undefined, when: (at) => at })
    assert.deepEqual(unknown.lines[0].changes[0], { label: "Unit price", before: "123.45", after: "130.00" })
  })

  test("a set row's vocabulary token reads in words: a property party's role", () => {
    const [entry] = read([event({ table: "property_party", rowId: SUBSCRIPTION, parentTable: "agreement", parentId: AGREEMENT, action: "insert", changed: { role: [null, "tenant"], customer_id: [null, CUSTOMER] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Role", before: null, after: "Tenant" },
      { label: "Customer", before: null, after: "Østerbro Boligselskab" },
    ])
  })

  test("a drop-off point's hours: the weekday in words and a time of day to the minute; free text and a code stay as typed", () => {
    const [entry] = read([event({ table: "drop_off_point_hours", rowId: SUBSCRIPTION, parentTable: "agreement", parentId: AGREEMENT, action: "insert", changed: { weekday: [null, "friday"], opens_at: [null, "09:00:00"], closes_at: [null, "17:30:00"], note: [null, "back gate"], code: [null, "pl-cph-2027"] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Weekday", before: null, after: "Friday" },
      { label: "Opens at", before: null, after: "09:00" },
      { label: "Closes at", before: null, after: "17:30" },
      { label: "Note", before: null, after: "back gate" },
      { label: "Code", before: null, after: "pl-cph-2027" },
    ])
  })

  test("a licence class reads as people write it; free text or a code equal to some list's token stays exactly as typed", () => {
    const [entry] = read([event({ table: "driver", changed: { licence_class: ["c", "ce"], name: ["monthly", "tenant"], note: [null, "b"], code: [null, "friday"] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Licence class", before: "C", after: "CE" },
      { label: "Name", before: "monthly", after: "tenant" },
      { label: "Note", before: null, after: "b" },
      { label: "Code", before: null, after: "friday" },
    ])
  })

  test("an account a column names (`closed_by`) is the change's author by their name, another the store holds by its name, else unnamed — never the uuid", () => {
    const OTHER_USER = "0199a000-0000-7000-8000-0000000000bb"
    const [entry] = read([event({ changed: { closed_by: [null, TESTER.id], reviewed_by: [OTHER_USER, CUSTOMER] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Closed by", before: null, after: "Mette Holm" },
      { label: "Reviewed by", before: "Unnamed", after: "Østerbro Boligselskab" },
    ])
  })
})

describe("a column its form names otherwise (QA of #705)", () => {
  test("reads as the form asks it: an inspection's outcome is its Verdict, in the option's words; a column no field names keeps the database's", () => {
    const inspection = { table: "field_inspection", rowId: AGREEMENT } as const
    const fieldOf = historyFieldsOf(INSPECTION_FORM.sections.flatMap((section) => section.fields))
    const [entry] = historyEntriesOf([event({ table: "field_inspection", changed: { outcome: ["compliant", "major"], legacy_note: ["Gate on the left", "Gate on the right"] } })], inspection, { nameOf: () => undefined, when: (at) => at, fieldOf })
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Verdict", before: "Compliant", after: "Major finding" },
      { label: "Legacy note", before: "Gate on the left", after: "Gate on the right" },
    ])
    assert.equal(fieldIdOf("shared_collection_point_id"), "sharedCollectionPointId")
  })
})

describe("a container moved to another subscription (#771)", () => {
  const CONTAINER = "0199a000-0000-7000-8000-0000000000c1"
  const OLD_PLACEMENT = "0199a000-0000-7000-8000-0000000000c2"
  const NEW_PLACEMENT = "0199a000-0000-7000-8000-0000000000c3"
  const container = { table: "container", rowId: CONTAINER } as const
  const placement = (overrides: Partial<AuditEvent>) => event({ table: "container_service_placement", parentTable: "container", parentId: CONTAINER, transactionId: "41", ...overrides })
  const readContainer = (events: AuditEvent[]) => historyEntriesOf(events, container, { nameOf: (id) => (id === SUBSCRIPTION ? "CAI-AGR-006 · Residual 240L" : undefined), when: (at) => at.slice(0, 10) })

  test("one request ending its placement on a day and beginning the next under another subscription on it is one move", () => {
    const [entry] = readContainer([
      placement({ rowId: NEW_PLACEMENT, action: "insert", changed: { container_id: [null, CONTAINER], subscription_id: [null, SUBSCRIPTION], valid_from: [null, "2026-12-14"] } }),
      placement({ rowId: OLD_PLACEMENT, action: "update", changed: { valid_to: [null, "2026-12-14"] } }),
    ])
    assert.deepEqual(entry.lines, [{ what: "Moved to subscription CAI-AGR-006 · Residual 240L from 2026-12-14", changes: [] }])
  })

  test("a placement ended on another day than the next begins stays two lines", () => {
    const [entry] = readContainer([
      placement({ rowId: NEW_PLACEMENT, action: "insert", changed: { subscription_id: [null, SUBSCRIPTION], valid_from: [null, "2026-12-20"] } }),
      placement({ rowId: OLD_PLACEMENT, action: "update", changed: { valid_to: [null, "2026-12-14"] } }),
    ])
    assert.equal(entry.lines.length, 2)
  })
})
