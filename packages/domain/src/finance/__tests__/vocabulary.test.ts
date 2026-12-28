// The weight review's vocabulary, held to the shape every vocabulary module
// keeps (src/__tests__/vocabulary.ts), and to the rule of its own: `captured`
// is no decision yet.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { defineVocabularyTests } from "../../__tests__/vocabulary"
import * as vocabulary from "../vocabulary"

defineVocabularyTests("Finance", vocabulary, vocabulary.FINANCE_VOCABULARIES)

describe("the weight review vocabulary's own rule", () => {
  test("a weight is judged by three decisions and read in four statuses, captured being no decision yet", () => {
    assert.deepEqual([...vocabulary.WEIGHT_REVIEW_STATUSES], ["captured", ...vocabulary.WEIGHT_REVIEW_DECISIONS])
  })
})
