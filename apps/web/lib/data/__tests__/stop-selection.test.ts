import assert from "node:assert/strict"
import { test } from "node:test"

import { openStopsWait, selectAllState, selectionApplies, selectionSentence, splitOfTickedWaits, stillTicked, tickedThatApply, toggledAllShown, toggledStop } from "../stop-selection"

const stops = [
  { id: "a", status: "planned" },
  { id: "b", status: "completed" },
  { id: "c", status: "planned" },
  { id: "d", status: "skipped" },
]

test("the header's box is clear with none of the shown stops ticked, ticked with all, a dash with some", () => {
  assert.equal(selectAllState(["a", "c"], new Set()), false)
  assert.equal(selectAllState(["a", "c"], new Set(["b"])), false)
  assert.equal(selectAllState(["a", "c"], new Set(["a"])), "indeterminate")
  assert.equal(selectAllState(["a", "c"], new Set(["a", "c", "d"])), true)
  assert.equal(selectAllState([], new Set(["a"])), false)
})

test("the header's box ticks every stop shown, and clears them once all are ticked, keeping the ticks of stops not shown", () => {
  assert.deepEqual([...toggledAllShown(["a", "c"], new Set(["d"]))].sort(), ["a", "c", "d"])
  assert.deepEqual([...toggledAllShown(["a", "c"], new Set(["a"]))].sort(), ["a", "c"])
  assert.deepEqual([...toggledAllShown(["a", "c"], new Set(["a", "c", "d"]))], ["d"])
})

test("one stop's box ticks or clears it alone", () => {
  assert.deepEqual([...toggledStop(new Set(["a"]), "c", true)].sort(), ["a", "c"])
  assert.deepEqual([...toggledStop(new Set(["a", "c"]), "a", false)], ["c"])
})

test("a tick naming a stop the route no longer carries is dropped, and the same set kept where none is", () => {
  const ticked = new Set(["a", "z"])
  assert.deepEqual([...stillTicked(ticked, stops)], ["a"])
  const kept = new Set(["a", "c"])
  assert.equal(stillTicked(kept, stops), kept)
})

test("the selection counts the ticked stops and how many the search or the Filters hide", () => {
  assert.equal(selectionSentence(new Set(["a"]), ["a", "b"]), "1 stop selected")
  assert.equal(selectionSentence(new Set(["a", "c", "d"]), ["a", "c"]), "3 stops selected, 1 not shown")
})

test("a command over the ticked stops takes the open ones, in the route's order, and says so where they mix", () => {
  assert.deepEqual(tickedThatApply(stops, new Set(["c", "b", "a"])), ["a", "c"])
  assert.equal(selectionApplies(2, 2, "moved"), undefined)
  assert.equal(selectionApplies(2, 5, "moved"), "2 of 5 selected stops can be moved: the others are not open")
  assert.equal(selectionApplies(0, 2, "removed"), "0 of 2 selected stops can be removed: none is open")
  assert.equal(selectionApplies(1, 2, "removed"), "1 of 2 selected stops can be removed: the other is not open")
})

test("the commands over the open stops say why they wait: a move and an optimisation want one, a new order and a split two", () => {
  assert.equal(openStopsWait("Move stops", "RC-1042", 0), "RC-1042 has no open stop to move")
  assert.equal(openStopsWait("Move stops", "RC-1042", 1), undefined)
  assert.equal(openStopsWait("Optimise", "RC-1042", 0), "RC-1042 has no open stop to optimise")
  assert.equal(openStopsWait("Reorder stops", "RC-1042", 1), "RC-1042 has one open stop: there is no order to change")
  assert.equal(openStopsWait("Reorder stops", "RC-1042", 2), undefined)
  assert.equal(openStopsWait("Split route", "RC-1042", 0), "RC-1042 has no open stop: a split takes some and leaves at least one")
  assert.equal(openStopsWait("Split route", "RC-1042", 2), undefined)
})

test("a split of the ticked stops leaves the route at least one open stop", () => {
  assert.equal(splitOfTickedWaits("RC-1042", 3, 3), "A split leaves RC-1042 at least one open stop: tick fewer")
  assert.equal(splitOfTickedWaits("RC-1042", 2, 3), undefined)
  assert.equal(splitOfTickedWaits("RC-1042", 0, 3), undefined)
})
