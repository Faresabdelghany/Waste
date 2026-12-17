// The notifications vocabulary (O16 of #290), held to the shape every
// vocabulary module keeps (src/__tests__/vocabulary.ts).
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { defineVocabularyTests } from "../../__tests__/vocabulary"
import * as vocabulary from "../vocabulary"

defineVocabularyTests("notifications", vocabulary, vocabulary.NOTIFICATIONS_VOCABULARIES, { BROADCAST_NOTICES: "CUSTOMER_NOTICE_EVENTS", BILLING_NOTICES: "CUSTOMER_NOTICE_EVENTS" })

describe("a notice's purpose (C16 of #291)", () => {
  test("is billing for a document's e-mail and service for every other notice, so a document is owed whatever the customer chose", () => {
    assert.deepEqual(
      vocabulary.CUSTOMER_NOTICE_EVENTS.filter((notice) => vocabulary.noticePurpose(notice) === "billing"),
      ["invoice-issued", "credit-note-issued"],
    )
  })
})
