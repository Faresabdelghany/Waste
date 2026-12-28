// What a Registry suite writes when its test needs a record of another
// family in a given state (Issue #79): a status moved the way the record's
// own PATCH moves it.
import assert from "node:assert/strict"

import type { Call } from "./calls"

/** Copenhagen town hall, the point every located fixture sits on. */
export const TOWN_HALL = { type: "Point", coordinates: [12.5683, 55.6761] }

/** Moves a record to a status the way its own PATCH does: how a customer goes inactive, a property stops being served. */
export async function setStatus(call: Call, path: string, status: string): Promise<void> {
  const response = await call(path, { method: "PATCH", body: { status } })
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
}
