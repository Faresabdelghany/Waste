// What a photo is made to fit (O1 of #290).
import assert from "node:assert/strict"
import { test } from "node:test"

import { fitWithin, PHOTO_MAX_EDGE } from "../proof-rules"

test("a photo is scaled to fit its longer edge within 1600 px, its shape kept, and a smaller one is left as it is", () => {
  assert.equal(PHOTO_MAX_EDGE, 1600)
  assert.deepEqual(fitWithin(4032, 3024, PHOTO_MAX_EDGE), { width: 1600, height: 1200 })
  assert.deepEqual(fitWithin(3024, 4032, PHOTO_MAX_EDGE), { width: 1200, height: 1600 })
  assert.deepEqual(fitWithin(1000, 3000, PHOTO_MAX_EDGE), { width: 533, height: 1600 })
  assert.deepEqual(fitWithin(800, 600, PHOTO_MAX_EDGE), { width: 800, height: 600 })
})
