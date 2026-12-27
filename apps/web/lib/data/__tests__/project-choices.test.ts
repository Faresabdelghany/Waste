// The lists a project's fields choose from: every value offered is one the
// contract takes, and a value a project holds already stays on offer.
import assert from "node:assert/strict"
import { test } from "node:test"

import { Currency, KnownTimezone, Language } from "@waste/contracts/codes"

import { choicesWith, currencyChoices, kindChoices, languageChoices, timezoneChoices, type Choice } from "../project-choices"

const values = (choices: readonly Choice[]) => choices.map((choice) => choice.value)

test("every currency, language and timezone offered is one the contract takes, named once", () => {
  for (const [choices, shape] of [
    [currencyChoices(), Currency],
    [languageChoices(), Language],
    [timezoneChoices(), KnownTimezone],
  ] as const) {
    assert.deepEqual(values(choices).filter((value) => !shape.safeParse(value).success), [])
    assert.equal(new Set(values(choices)).size, choices.length)
    assert.equal(new Set(choices.map((choice) => choice.label)).size, choices.length)
  }
})

test("the demo company's own values are on offer", () => {
  assert.ok(["DKK", "EGP"].every((code) => values(currencyChoices()).includes(code)))
  assert.ok(["da", "ar"].every((tag) => values(languageChoices()).includes(tag)))
  assert.ok(["Europe/Copenhagen", "Africa/Cairo"].every((zone) => values(timezoneChoices()).includes(zone)))
  assert.ok(["Municipality", "Business unit"].every((kind) => values(kindChoices()).includes(kind)))
})

test("a value no list names is offered first, and nothing is added for an empty one or one named", () => {
  assert.deepEqual(choicesWith(kindChoices(), "Harbour")[0], { value: "Harbour", label: "Harbour" })
  assert.equal(choicesWith(kindChoices(), "").length, kindChoices().length)
  assert.equal(choicesWith(kindChoices(), "Region").length, kindChoices().length)
})
