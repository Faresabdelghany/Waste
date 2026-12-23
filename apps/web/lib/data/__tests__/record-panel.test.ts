import assert from "node:assert/strict"
import { test } from "node:test"

import { panelFactsOf, panelMoves } from "@/lib/data/record-panel"

const labels = (facts: { label: string }[]) => facts.map((fact) => fact.label)

test("a vehicle leads with its type, capacity and fractions, and the rest stands in named groups", () => {
  const facts = { Registration: "CN 42 018", Callsign: "WH-24", Kind: "Powered vehicle", Type: "Rear loader", Ownership: "Company", Capacity: "18 t", Fractions: "Residual", Project: "Copenhagen Central" }
  const panel = panelFactsOf("fleet.vehicles", facts)
  assert.deepEqual(labels(panel.key), ["Type", "Capacity", "Fractions"])
  assert.deepEqual(
    panel.groups.map((group) => [group.title, labels(group.facts)]),
    [
      ["Vehicle", ["Registration", "Callsign", "Kind"]],
      ["Assignment", ["Ownership", "Project"]],
    ],
  )
})

test("every fact is shown once: one no group names stands under Record details", () => {
  const facts = { Net: "DKK 10.00", Quantity: "1", "Service date": "2026-12-21", Kind: "Pickup", Unheard: "of" }
  const panel = panelFactsOf("commercial.events", facts)
  assert.deepEqual(labels(panel.key), ["Net", "Quantity", "Service date"])
  assert.deepEqual(panel.groups.at(-1), { title: "Record details", facts: [{ label: "Unheard", value: "of" }] })
  assert.deepEqual([...labels(panel.key), ...panel.groups.flatMap((group) => labels(group.facts))].toSorted(), Object.keys(facts).toSorted())
})

test("a key fact the record lacks gives its place to the next", () => {
  assert.deepEqual(labels(panelFactsOf("route-studio.pickups", { Route: "RC-1", Stop: "2", "Waste fraction": "Paper" }).key), ["Route", "Stop", "Waste fraction"])
})

test("a subscription is laid out as itself, not as the agreement it is listed with", () => {
  const panel = panelFactsOf("customers.agreements", { Kind: "Subscription", Agreement: "AGR-1", Product: "Residual 240L", Quantity: "2", "Valid from": "2026-01-01" })
  assert.deepEqual(labels(panel.key), ["Product", "Quantity", "Valid from"])
})

test("a sales contract's prices are its own list's, not a fact beside it", () => {
  const panel = panelFactsOf("commercial.sales-contracts", { Buyer: "Harbor", Prices: "From 2026-11-13: DKK 920.00/t" })
  assert.deepEqual(panel.groups, [])
})

test("a module with no layout leads with its first three facts", () => {
  const panel = panelFactsOf("configure.templates", { Members: "Two", Status: "Active", Queue: "East", Project: "Copenhagen" })
  assert.deepEqual([labels(panel.key), panel.groups.map((group) => group.title)], [["Members", "Status", "Queue"], ["Record details"]])
})

test("a move is named by what it does, and those that end the record come last", () => {
  assert.deepEqual(panelMoves(["Retired", "Unavailable", "Maintenance"], "Vehicle"), [
    { status: "Unavailable", label: "Mark unavailable", ends: false },
    { status: "Maintenance", label: "Send to maintenance", ends: false },
    { status: "Retired", label: "Retire vehicle", ends: true },
  ])
  assert.deepEqual(panelMoves(["Merge areas"], "Planning area"), [{ status: "Merge areas", label: "Merge areas", ends: false }])
})
