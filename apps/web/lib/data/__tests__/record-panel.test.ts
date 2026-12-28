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
  const facts = { Route: "RC-1", Stop: "2", "Waste fraction": "Paper", Type: "Emptying", Unheard: "of" }
  const panel = panelFactsOf("route-studio.pickups", facts)
  assert.deepEqual(labels(panel.key), ["Route", "Stop", "Waste fraction"])
  assert.deepEqual(panel.groups.at(-1), { title: "Record details", facts: [{ label: "Unheard", value: "of" }] })
  assert.deepEqual([...labels(panel.key), ...panel.groups.flatMap((group) => labels(group.facts))].toSorted(), Object.keys(facts).toSorted())
})

test("a key fact the record lacks gives its place to the next", () => {
  assert.deepEqual(labels(panelFactsOf("route-studio.pickups", { Route: "RC-1", Stop: "2", "Waste fraction": "Paper" }).key), ["Route", "Stop", "Waste fraction"])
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
