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

const CONTAINER = "0199a000-0000-7000-8000-000000000001"
const BIN_240 = "0199a000-0000-7000-8000-000000000002"
const BIN_660 = "0199a000-0000-7000-8000-000000000003"
const PLACEMENT = "0199a000-0000-7000-8000-000000000004"
const PROPERTY = "0199a000-0000-7000-8000-000000000005"
const TESTER = { id: "0199a000-0000-7000-8000-0000000000aa", fullName: "Mette Holm" }

let sequence = 0
function event(overrides: Partial<AuditEvent>): AuditEvent {
  sequence += 1
  return {
    id: `0199a000-0000-7000-8000-${String(sequence).padStart(12, "0")}`,
    recordedAt: "2026-10-24T08:30:00.000Z",
    projectId: null,
    table: "container",
    rowId: CONTAINER,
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
  [BIN_240, "240 L bin"],
  [BIN_660, "660 L bin"],
  [PROPERTY, "Parkvej 18"],
])
const subject = { table: "container", rowId: CONTAINER } as const
const read = (events: AuditEvent[]) => historyEntriesOf(events, subject, { nameOf: (id) => names.get(id), when: (at) => `at ${at.slice(11, 16)}` })

describe("a row's history", () => {
  test("the row's own change says the columns that moved, before and after, by whom, when and why", () => {
    const [entry] = read([event({ changed: { status: ["draft", "active"], ownership: ["customer", "company"] }, reason: "Bought from the property", transactionId: "7" })])
    assert.deepEqual(entry, {
      key: "7",
      when: "at 08:30",
      who: "Mette Holm",
      reason: "Bought from the property",
      lines: [
        {
          what: "Changed",
          changes: [
            { label: "Status", before: "Draft", after: "Active" },
            { label: "Ownership", before: "Customer", after: "Company" },
          ],
        },
      ],
    })
  })

  test("a reference is named by the row it points at, an unknown one as unnamed — never its id —, and a cleared value is null", () => {
    const [entry] = read([
      event({ changed: { container_type_id: [BIN_240, BIN_660], warehouse_id: ["0199a000-0000-7000-8000-0000000000ff", null], valid_to: ["2027-01-01", null] } }),
    ])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Container type", before: "240 L bin", after: "660 L bin" },
      { label: "Warehouse", before: "Unnamed", after: null },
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
    const entries = read([event({ action: "delete", changed: { label: ["BIN-1", null] }, transactionId: "9" }), event({ action: "insert", changed: { label: [null, "BIN-1"] }, transactionId: "2" })])
    assert.deepEqual(
      entries.map((entry) => entry.lines),
      [[{ what: "Deleted", changes: [] }], [{ what: "Created", changes: [] }]],
    )
  })

  test("a set's row is added, changed or removed by its table's name, its values shown and the column naming the row left out", () => {
    const set = { table: "container_service_placement", rowId: PLACEMENT, parentTable: "container", parentId: CONTAINER }
    const [added] = read([event({ ...set, action: "insert", changed: { container_id: [null, CONTAINER], property_id: [null, PROPERTY], quantity: [null, 2] } })])
    assert.deepEqual(added.lines, [
      {
        what: "Added container service placement",
        changes: [
          { label: "Property", before: null, after: "Parkvej 18" },
          { label: "Quantity", before: null, after: "2" },
        ],
      },
    ])
    const [removed] = read([event({ ...set, action: "delete", changed: { container_id: [CONTAINER, null], quantity: [2, null] } })])
    assert.deepEqual(removed.lines, [{ what: "Removed container service placement", changes: [{ label: "Quantity", before: "2", after: null }] }])
    const [changed] = read([event({ ...set, table: "role_grant", action: "update", changed: { is_allowed: [false, true] } })])
    assert.deepEqual(changed.lines, [{ what: "Changed role grant", changes: [{ label: "Is allowed", before: "No", after: "Yes" }] }])
  })

  test("one request's changes are one entry, in the order the log answered them; entries stay newest first", () => {
    const entries = read([
      event({ transactionId: "12", changed: { status: ["active", "inactive"] } }),
      event({ transactionId: "11", table: "container_service_placement", rowId: PLACEMENT, parentTable: "container", parentId: CONTAINER, action: "insert", changed: { quantity: [null, 1] } }),
      event({ transactionId: "11", changed: { notes: ["", "Two bins"] } }),
    ])
    assert.deepEqual(
      entries.map((entry) => [entry.key, entry.lines.map((line) => line.what)]),
      [
        ["12", ["Changed"]],
        ["11", ["Added container service placement", "Changed"]],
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
  test("a drop-off point's hours: the weekday in words and a time of day to the minute; free text and a code stay as typed", () => {
    const [entry] = read([event({ table: "drop_off_point_hours", rowId: PLACEMENT, parentTable: "container", parentId: CONTAINER, action: "insert", changed: { weekday: [null, "friday"], opens_at: [null, "09:00:00"], closes_at: [null, "17:30:00"], note: [null, "back gate"], code: [null, "pl-cph-2027"] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Weekday", before: null, after: "Friday" },
      { label: "Opens at", before: null, after: "09:00" },
      { label: "Closes at", before: null, after: "17:30" },
      { label: "Note", before: null, after: "back gate" },
      { label: "Code", before: null, after: "pl-cph-2027" },
    ])
  })

  test("a licence class reads as people write it; free text or a code equal to some list's token stays exactly as typed", () => {
    const [entry] = read([event({ table: "driver", changed: { licence_class: ["c", "ce"], name: ["friday", "company"], note: [null, "b"], code: [null, "friday"] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Licence class", before: "C", after: "CE" },
      { label: "Name", before: "friday", after: "company" },
      { label: "Note", before: null, after: "b" },
      { label: "Code", before: null, after: "friday" },
    ])
  })

  test("an account a column names (`closed_by`) is the change's author by their name, another the store holds by its name, else unnamed — never the uuid", () => {
    const OTHER_USER = "0199a000-0000-7000-8000-0000000000bb"
    const [entry] = read([event({ changed: { closed_by: [null, TESTER.id], reviewed_by: [OTHER_USER, BIN_240] } })])
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Closed by", before: null, after: "Mette Holm" },
      { label: "Reviewed by", before: "Unnamed", after: "240 L bin" },
    ])
  })
})

describe("a column its form names otherwise (QA of #705)", () => {
  test("reads as the form asks it: an inspection's outcome is its Verdict, in the option's words; a column no field names keeps the database's", () => {
    const inspection = { table: "field_inspection", rowId: CONTAINER } as const
    const fieldOf = historyFieldsOf(INSPECTION_FORM.sections.flatMap((section) => section.fields))
    const [entry] = historyEntriesOf([event({ table: "field_inspection", changed: { outcome: ["compliant", "major"], legacy_note: ["Gate on the left", "Gate on the right"] } })], inspection, { nameOf: () => undefined, when: (at) => at, fieldOf })
    assert.deepEqual(entry.lines[0].changes, [
      { label: "Verdict", before: "Compliant", after: "Major finding" },
      { label: "Legacy note", before: "Gate on the left", after: "Gate on the right" },
    ])
    assert.equal(fieldIdOf("waste_fraction_id"), "wasteFractionId")
  })
})
