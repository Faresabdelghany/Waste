// What a record's side panel leads with and how it groups the rest: three key
// facts, then named groups. The mappings under lib/api/records write a
// record's facts as one flat list; this table is the only place that says
// which of them a reader looks for first. A fact no group names is never
// dropped: it stands in the last group, "Record details".
import type { ModuleKey } from "@waste/domain/access/modules"

import { statusToken } from "@/lib/records/fields"

type FactGroupLayout = readonly [title: string, labels: readonly string[]]

type PanelLayout = {
  /** The facts that lead, in order of preference: the first three the record holds are shown. */
  key: readonly string[]
  groups?: readonly FactGroupLayout[]
  /** Facts the record's own lists already say in full, left out of the groups. */
  listed?: readonly string[]
}

export type PanelFact = { label: string; value: string }
export type PanelFactGroup = { title: string; facts: PanelFact[] }
export type PanelFacts = { key: PanelFact[]; groups: PanelFactGroup[] }

const KEY_FACTS = 3
const REST_TITLE = "Record details"

/** A module that lists more than one kind of record names the others by their `Kind` fact, after a `#`. */
type LayoutKey = ModuleKey | `${ModuleKey}#${string}`

const LAYOUTS: Partial<Record<LayoutKey, PanelLayout>> = {
  "fleet.vehicles": {
    key: ["Type", "Capacity", "Fractions"],
    groups: [
      ["Vehicle", ["Registration", "Callsign", "Kind", "Compartments", "Fuel", "Required licence class", "Telematics"]],
      ["Assignment", ["Ownership", "Home depot", "Project"]],
    ],
  },
  "fleet.drivers": {
    key: ["Licence", "Shift", "App access"],
    groups: [["Employment", ["Employer", "Employment", "Workforce reference", "Licence number", "Home depot", "Project"]]],
  },
  "fleet.vehicle-planning": {
    key: ["Vehicle", "Driver", "Window"],
    groups: [["Allocation", ["Trailer", "Depot", "Waste fraction", "Required capacity", "Note", "Project"]]],
  },
  "resources.containers": {
    key: ["Container type", "Asset state", "Ownership"],
    groups: [
      ["Service", ["Placement", "Subscription", "Waste fractions", "Service frequency", "Public placement", "Warehouse", "State since"]],
      ["Identification", ["Container ID", "Barcode", "RFID", "Serial number", "Notes", "Project"]],
    ],
  },
  "resources.inventory": {
    key: ["Container", "From", "To"],
    groups: [["Movement", ["Kind", "Occurred at", "Recorded at", "Reason", "Reference", "Placement", "Corrects", "Project"]]],
  },
  "resources.depots": {
    key: ["Hours", "Kind", "Ownership"],
    groups: [["Location", ["Address", "Coordinates", "Vehicle capacity", "Weighbridge", "Transfer station", "Fractions"]]],
  },
  "resources.warehouses": { key: ["Code", "Address", "Project"] },
  "resources.drop-off-points": {
    key: ["Kind", "Holidays", "Project"],
    groups: [
      ["Visiting", ["Opening", "Exceptions", "Takes", "Public note"]],
      ["Location", ["Address", "Coordinates", "Code"]],
    ],
  },
  "resources.sensors": {
    key: ["Fill level", "Battery", "Last measurement"],
    groups: [["Connection", ["Network", "RSSI", "Container", "Project"]]],
  },
  "resources.bales": {
    key: ["Net", "Grade", "Location"],
    groups: [["Bale", ["Sorted from", "Pressed", "Station", "Voided", "Project"]]],
  },
  "customers.contacts": {
    key: ["Phone", "Consent", "Kind"],
    groups: [["Contact details", ["Email", "Billing address"]]],
  },
  "customers.properties": {
    key: ["Owners", "Payers", "Service contacts"],
    groups: [["Location", ["Address", "Coordinates", "Address register", "Access hours", "Driver instructions"]]],
  },
  "customers.groups": { key: ["Purpose", "Responsible customer", "Project"] },
  "customers.shared": {
    key: ["Access", "Availability", "Eligibility"],
    groups: [
      ["Location", ["Address", "Coordinates", "Access conditions", "Driver instructions"]],
      ["Service", ["Type", "Operating model", "Billing", "Responsible customer", "Project"]],
    ],
  },
  "customers.agreements": {
    key: ["Customer", "Valid from", "Valid to"],
    groups: [["Billing", ["Payer", "Billing", "Currency", "Price list"]]],
  },
  "customers.agreements#Subscription": {
    key: ["Product", "Quantity", "Valid from"],
    groups: [["Service", ["Property", "Shared collection point", "Agreement", "Valid to"]]],
  },
  "customers.applications": {
    key: ["Decision", "In force", "Received"],
    groups: [
      ["Decision", ["Outcome", "Decided", "Conditions", "How to appeal"]],
      ["Application", ["Customer", "Property", "Shared point", "Subscription", "Kind", "Channel", "Number", "Project"]],
    ],
  },
  "customers.right-sizing": {
    key: ["Proposed", "Suggested product", "Estimates"],
    groups: [["Proposal", ["Subscription", "Product", "Newest estimate", "Changed from", "Decided", "Dismissed", "Project"]]],
  },
  "customers.sales": {
    key: ["Source", "Phone", "Email"],
    groups: [["Prospect", ["Prospect", "Registration number", "Billing address", "Customer", "Lost because"]]],
  },
  "customers.sales#Quotation": {
    key: ["Gross", "Offer stands until", "Reading"],
    groups: [
      ["Offer", ["Lead", "Lines", "Net", "VAT", "Price list", "Billing cadence", "Service starts on"]],
      ["Answer", ["Sent on", "Sent to", "Accepted by", "Accepted on", "Accepted by way of", "Customer", "Agreement", "Reason"]],
    ],
  },
  "commercial.products": {
    key: ["Unit", "Service frequency", "VAT"],
    groups: [
      ["Service", ["Type", "Container type", "Waste fraction", "Free days", "Project"]],
      ["Invoicing", ["Invoice name", "Invoice code"]],
    ],
  },
  "commercial.price-rows": {
    key: ["Amount", "Unit", "Effective from"],
    groups: [["Applies to", ["Product", "Price list", "Zone", "Customer type", "Container type", "Waste fraction", "Negotiated customer", "From quantity", "Effective to"]]],
  },
  "commercial.price-rows#Price list": { key: ["Currency", "Valid from", "Valid to"] },
  "commercial.events": {
    key: ["Block reason", "Held for review", "Net", "Quantity", "Service date"],
    groups: [
      ["Billing", ["Customer", "Payer", "Agreement", "Product", "Unit price", "Net", "VAT", "Currency", "Weight", "Charge period", "Invoiced", "Cancelled"]],
      ["Origin", ["Kind", "Route", "Origin", "Service date", "Ticket", "Unload", "Evidence", "Override reason", "Note"]],
    ],
  },
  "commercial.billing": {
    key: ["Net", "VAT", "Invoices"],
    groups: [
      ["Scope", ["Project", "Period", "Events", "Excluded customers"]],
      ["Run", ["Requested by", "Completed", "Note"]],
    ],
  },
  "commercial.invoices": {
    key: ["Gross", "Outstanding", "Due"],
    groups: [
      ["Amounts", ["Net", "VAT", "Paid", "Payment", "Credit notes", "Currency"]],
      ["Billing", ["Customer", "Period", "Billing run", "Credits", "Credit reason", "Note"]],
    ],
  },
  "commercial.payments": {
    key: ["Amount", "Allocated", "Unallocated"],
    groups: [["Payment", ["Payer", "Paid on", "Reference", "Bank text", "Refunded", "Note", "Currency"]]],
  },
  "commercial.settlements": {
    key: ["Net", "Lines", "Period"],
    groups: [["Settlement", ["Service provider", "Service area", "Unpriced lines", "Currency", "Calculated", "Closed"]]],
  },
  "commercial.service-provider-prices": {
    key: ["Fee", "Bid", "Valid from"],
    groups: [["Applies to", ["Product", "Service provider", "Service area", "Currency", "Index", "Valid to"]]],
  },
  "commercial.sales-contracts": {
    key: ["Quantity", "Buyer", "Period"],
    groups: [["Contract", ["Grade", "Reference", "Currency", "Project"]]],
    listed: ["Prices"],
  },
  "service-providers.service-areas": {
    key: ["Service provider", "Waste fractions", "Valid from"],
    groups: [["Area", ["Service area", "Planning areas", "Boundary", "Valid to"]]],
  },
  "service-providers.activities": {
    key: ["Due", "Kind", "Reading"],
    groups: [["What is asked", ["Service area", "Route scheme", "New days", "New vehicle", "New driver", "New stops", "New fractions", "From", "New version"]]],
  },
  "service-providers.service-provider-workspace": {
    key: ["Role", "Service provider", "Identity"],
    groups: [["Access", ["Email", "Roles", "Projects", "Primary administrator"]]],
  },
  "route-studio.pickups": {
    key: ["Reason", "Arrived at", "Route", "Stop", "Waste fraction"],
    groups: [
      ["Stop", ["Stop", "Type", "Address", "Driver", "Subscription", "Added by", "Project"]],
      ["Container", ["Container ID", "Container Type", "Waste fraction", "Fill estimate", "Contaminant code", "Replacement", "Back to warehouse"]],
    ],
  },
  "route-studio.weights": {
    key: ["Net", "On board", "Difference", "Tolerance"],
    groups: [
      ["Weighing", ["Gross", "Tare", "Tolerance", "Waste fraction", "Refused"]],
      ["Source", ["Route", "Station", "Ticket", "Occurred", "Source", "Note"]],
    ],
  },
  "route-studio.weighbridge": {
    key: ["Net", "Gross", "Tare"],
    groups: [
      ["Load", ["Waste fraction", "Waste code", "Weighed", "Station"]],
      ["Matching", ["Waited for", "Vehicle", "Plate", "Ticket", "Route", "Unload", "Dismissed"]],
    ],
  },
  "operate.scale-house": {
    key: ["Net", "Gross", "Tare"],
    groups: [
      ["Load", ["Weighed in", "Weighed out", "Weighed on", "Trailer", "Container"]],
      ["Visit", ["Plate", "For", "Customer", "Agreement", "Visitor", "Haulier", "Site", "Ticket"]],
    ],
  },
  "operate.inspections": {
    key: ["Verdict", "Container", "Property", "Inspected"],
    groups: [["Inspection", ["Findings", "Note", "Inspector", "Photos", "Closed", "Project"]]],
  },
  "operate.bulky-bookings": {
    key: ["Day", "Place", "Waste fraction"],
    groups: [
      ["Collection", ["Items", "Note", "Route", "Cancelled because"]],
      ["Booking", ["Customer", "Agreement", "Project"]],
    ],
  },
  "operate.exceptions": {
    key: ["Severity", "Detected", "Acknowledged"],
    groups: [
      ["Alert", ["Kind", "Raised by", "Rule", "Project"]],
      ["Follow-up", ["Ticket", "Resolved", "Resolution note"]],
    ],
  },
}

function layoutOf(moduleKey: string, facts: Readonly<Record<string, string>>): PanelLayout | undefined {
  const layouts: Readonly<Record<string, PanelLayout | undefined>> = LAYOUTS
  return layouts[`${moduleKey}#${facts.Kind ?? ""}`] ?? layouts[moduleKey]
}

/** A record's facts as its panel shows them: each once, the key ones out of the groups; a module with no layout leads with its first three. */
export function panelFactsOf(moduleKey: string, facts: Readonly<Record<string, string>>): PanelFacts {
  const layout = layoutOf(moduleKey, facts)
  const left = new Map(Object.entries(facts))
  const take = (label: string): PanelFact[] => {
    const value = left.get(label)
    if (value === undefined) return []
    left.delete(label)
    return [{ label, value }]
  }
  const key = (layout?.key ?? Object.keys(facts)).filter((label) => left.has(label)).slice(0, KEY_FACTS).flatMap(take)
  const groups = (layout?.groups ?? []).map(([title, labels]) => ({ title, facts: labels.flatMap(take) }))
  layout?.listed?.forEach(take)
  const rest = { title: REST_TITLE, facts: [...left].map(([label, value]) => ({ label, value })) }
  return { key, groups: [...groups, rest].filter((group) => group.facts.length > 0) }
}

/** What a move to a status is called on its button. `noun`: the verb needs the record named to say what it does. */
const MOVES: Readonly<Record<string, { verb: string; noun?: true }>> = {
  active: { verb: "Activate", noun: true },
  inactive: { verb: "Deactivate", noun: true },
  suspended: { verb: "Suspend", noun: true },
  unavailable: { verb: "Mark unavailable" },
  maintenance: { verb: "Send to maintenance" },
  retired: { verb: "Retire", noun: true },
  draft: { verb: "Move back to draft" },
  open: { verb: "Open", noun: true },
  restricted: { verb: "Restrict", noun: true },
  seasonal: { verb: "Set as seasonal" },
  closed: { verb: "Close", noun: true },
  cancelled: { verb: "Cancel", noun: true },
}

/** The statuses that end a record's working life: their moves come last, set apart by colour. */
const ENDINGS: ReadonlySet<string> = new Set(["inactive", "retired", "closed", "cancelled", "rejected", "archived"])

function endsRecord(status: string): boolean {
  return ENDINGS.has(statusToken(status))
}

/** The moves as the panel's footer offers them: by what they do, never the status alone, those that end the record last. */
export function panelMoves(transitions: readonly string[], noun: string): { status: string; label: string; ends: boolean }[] {
  const moves = transitions.map((status) => {
    const move = MOVES[statusToken(status)]
    const label = move === undefined ? status : move.noun ? `${move.verb} ${noun.toLowerCase()}` : move.verb
    return { status, label, ends: endsRecord(status) }
  })
  return [...moves.filter((move) => !move.ends), ...moves.filter((move) => move.ends)]
}
