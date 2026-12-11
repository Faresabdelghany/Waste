// What a settlement statement says (#291 slice 25, #292 C25): the model the
// invoice layout prints for a closed Settlement, a pure function of the
// statement's frozen row. The provider is the seller, the company the buyer
// that issued it by self-billing; the amounts are net, the lines say what a
// reversal and a weight charge are, and the total is the lines' sum.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { settlementStatementDocumentOf, type SettlementStatementInput, type SettlementStatementLine } from "../settlement-statement"

const line = (overrides: Partial<SettlementStatementLine> = {}): SettlementStatementLine => ({
  billableEventId: "01a0d3a5-e5e0-7000-8000-000000000001",
  description: "Restaffald 240 L",
  serviceDate: "2026-09-07",
  quantity: 1,
  unitPriceMinor: 5_000,
  netMinor: 5_000,
  reversal: false,
  weightKg: null,
  ...overrides,
})

const statement = (overrides: Partial<SettlementStatementInput> = {}): SettlementStatementInput => {
  const lines = overrides.lines ?? [line(), line({ serviceDate: "2026-10-05", unitPriceMinor: 5_500, netMinor: 5_500 }), line({ reversal: true, netMinor: -5_000 })]
  return {
    label: "SB-3",
    language: "da",
    currency: "DKK",
    issuedOn: "2026-11-03",
    periodFrom: "2026-06-01",
    periodTo: "2026-10-31",
    netMinor: lines.reduce((sum, row) => sum + row.netMinor, 0),
    lines,
    parties: {
      provider: { legalName: "NordRen ApS", registrationNumber: "31415926", country: "DK" },
      company: { legalName: "Kystbyen Renovation A/S", registrationNumber: "12345678", vatNumber: "DK12345678", postalAddress: "Havnegade 4\n2100 København Ø" },
      serviceArea: { code: "CA-Ø-2", name: "Østerbro" },
    },
    ...overrides,
  }
}

describe("a settlement statement's document", () => {
  test("is the provider's, issued by the company on its behalf: the provider heads it as the seller and the company is the buyer", () => {
    const document = settlementStatementDocumentOf(statement())
    assert.equal(document.title, "Afregning")
    assert.equal(document.label, "SB-3")
    assert.equal(document.issuedOn, "2026-11-03", "the day it was closed, which its file carries")
    assert.deepEqual(document.seller, ["NordRen ApS", "CVR 31415926", "DK"])
    assert.deepEqual(document.buyer, ["Kystbyen Renovation A/S", "Havnegade 4", "2100 København Ø", "CVR 12345678", "Momsnr. DK12345678"])
    assert.deepEqual(document.facts, [
      ["Afregningsnr.", "SB-3"],
      ["Dato", "03.11.2026"],
      ["Periode", "01.06.2026 – 31.10.2026"],
      ["Serviceområde", "CA-Ø-2 Østerbro"],
    ])
    assert.deepEqual(document.payment, ["Selvfakturering: udstedt af Kystbyen Renovation A/S på vegne af NordRen ApS.", "Alle beløb er ekskl. moms."])
    assert.equal(document.fikLine, null, "nobody pays a statement by FI card: the company pays the provider")
  })

  test("prints every line net, a reversal named and negative, a weight charge with its kilograms, and the total as the lines' sum, with no VAT", () => {
    const lines = [line(), line({ reversal: true, netMinor: -5_000 }), line({ description: "Restaffald pr. ton", weightKg: 1_250, unitPriceMinor: 62_500, netMinor: 62_500 })]
    const document = settlementStatementDocumentOf(statement({ lines }))
    assert.deepEqual(document.columns, ["Beskrivelse", "Dato", "Antal", "Stykpris", "", "Beløb"])
    assert.deepEqual(document.lines, [
      ["Restaffald 240 L", "07.09.2026", "1", "50,00", "", "50,00"],
      ["Tilbageførsel: Restaffald 240 L", "07.09.2026", "1", "50,00", "", "-50,00"],
      ["Restaffald pr. ton, 1250 kg", "07.09.2026", "1", "625,00", "", "625,00"],
    ])
    assert.deepEqual(document.vat, [])
    assert.deepEqual(document.totals, [["I alt DKK", "625,00"]])
  })

  test("is English for any project that is not Danish", () => {
    const document = settlementStatementDocumentOf(statement({ language: "en" }))
    assert.equal(document.title, "Settlement statement")
    assert.deepEqual(document.facts.map(([label]) => label), ["Statement no.", "Date", "Period", "Service area"])
    assert.deepEqual(document.facts[2], ["Period", "1 June 2026 – 31 October 2026"])
    assert.deepEqual(document.totals, [["Total DKK", "55.00"]])
    assert.deepEqual(document.payment, ["Self-billing: issued by Kystbyen Renovation A/S on behalf of NordRen ApS.", "All amounts exclude VAT."])
  })

  test("is WinAnsi throughout, a character the standard fonts lack printed as ?", () => {
    const document = settlementStatementDocumentOf(statement({ parties: { ...statement().parties, provider: { legalName: "Łódź Haul Sp. z o.o.", registrationNumber: "1", country: "PL" } } }))
    assert.equal(document.seller[0], "?ód? Haul Sp. z o.o.")
  })

  test("refuses lines that do not add up to the statement's total, a broken row rather than a document that misstates it", () => {
    assert.throws(() => settlementStatementDocumentOf(statement({ netMinor: 1 })), /SB-3's lines' net 5500 is not the statement's 1/)
  })
})
