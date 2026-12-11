// A settlement statement's PDF (#291 slice 25, #292 C25): the model the
// domain makes of a statement's frozen row, laid out as an invoice is. The
// same model renders the same bytes, which a golden sha256 pins under
// pdf-lib's exact version, as the invoice's does (./invoice.test.ts); what the
// page says is read back from the file, its content streams inflated and its
// text operators decoded from WinAnsi hex.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { describe, test } from "node:test"
import { inflateSync } from "node:zlib"

import { settlementStatementDocumentOf, type SettlementStatementInput, type SettlementStatementLine } from "@waste/domain/finance/settlement-statement"

import { renderSettlementStatement } from "../settlement-statement"

/** The pdf-lib the golden was taken with; package.json pins it exactly. */
const PDF_LIB_VERSION = "1.17.1"

/** The sha256 of `statement()`'s file under PDF_LIB_VERSION. A layout change moves it on purpose; a pdf-lib bump moves it with the pin. */
const GOLDEN = "e5e9a991a37c313d56a14cdf09ef5ad3996cce68b5bd3603130d9d2e5f3e661c"

const line = (n: number, overrides: Partial<SettlementStatementLine> = {}): SettlementStatementLine => ({
  billableEventId: `01a0d3a5-e5e0-7000-8000-${String(n).padStart(12, "0")}`,
  description: `Restaffald 240 L, uge ${n}`,
  serviceDate: "2026-09-07",
  quantity: 1,
  unitPriceMinor: 5_000,
  netMinor: 5_000,
  reversal: false,
  weightKg: null,
  ...overrides,
})

const statement = (lines: SettlementStatementLine[] = [line(1), line(2), line(3, { reversal: true, netMinor: -5_000 })]): SettlementStatementInput => ({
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
})

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")

/** WinAnsi's characters at 0x80–0x9F that Latin-1 reads otherwise, the ones the model writes. */
const WIN_ANSI: Readonly<Record<string, string>> = { "\x80": "€", "\x85": "…", "\x96": "–", "\x97": "—" }

/** Every page's text, in drawing order: each FlateDecode stream read by its /Length and inflated, each `<hex> Tj` decoded from WinAnsi. */
function pagesOf(bytes: Uint8Array): string[][] {
  const file = Buffer.from(bytes)
  const pages: string[][] = []
  for (const match of file.toString("latin1").matchAll(/\/Filter \/FlateDecode\n\/Length (\d+)\n>>\nstream\n/g)) {
    const from = (match.index ?? 0) + match[0].length
    const content = inflateSync(Uint8Array.from(file.subarray(from, from + Number(match[1])))).toString("latin1")
    const texts = [...content.matchAll(/<([0-9A-Fa-f]*)> Tj/g)].map(([, hex]) => Buffer.from(hex, "hex").toString("latin1").replace(/[\x80-\x9f]/g, (character) => WIN_ANSI[character] ?? character))
    if (texts.length > 0) pages.push(texts)
  }
  return pages
}

describe("a settlement statement's PDF", () => {
  test("is the same bytes every time, one A4 page dated the day the settlement closed, with no clock in it", async () => {
    const document = settlementStatementDocumentOf(statement())
    const first = await renderSettlementStatement(document)
    assert.equal(sha256(first), sha256(await renderSettlementStatement(document)))
    const text = Buffer.from(first).toString("latin1")
    assert.match(text, /^%PDF-1\.7/)
    assert.doesNotMatch(text, /\/ID |\/Producer|\/ModDate/)
    assert.match(text, /\/CreationDate \(D:20261103000000Z\)/)
  })

  test("is pinned by its golden, under the pdf-lib it was taken with", async () => {
    const require = createRequire(import.meta.url)
    const installed = JSON.parse(await readFile(require.resolve("pdf-lib/package.json"), "utf8")) as { version: string }
    assert.equal(installed.version, PDF_LIB_VERSION, "pdf-lib moved: render statement() again, check the page by eye, and move GOLDEN with PDF_LIB_VERSION")
    assert.equal(sha256(await renderSettlementStatement(settlementStatementDocumentOf(statement()))), GOLDEN)
  })

  test("says what the model says: the provider as the seller, the company as the buyer, the facts, every line, the total and the self-billing note", async () => {
    const [page] = pagesOf(await renderSettlementStatement(settlementStatementDocumentOf(statement())))
    for (const said of ["NordRen ApS", "CVR 31415926", "Afregning", "SB-3", "Kystbyen Renovation A/S", "Havnegade 4", "Momsnr. DK12345678", "01.06.2026 – 31.10.2026", "CA-Ø-2 Østerbro", "Restaffald 240 L, uge 1", "Tilbageførsel: Restaffald 240 L, uge 3", "-50,00", "I alt DKK", "50,00", "Selvfakturering: udstedt af Kystbyen Renovation A/S på vegne af NordRen ApS.", "Alle beløb er ekskl. moms.", "SB-3 · 1/1"]) {
      assert.ok(page.includes(said), `the page says ${said}`)
    }
    assert.ok(!page.some((text) => /^Moms \d/.test(text)), "no VAT line: a settlement carries none")
  })

  test("runs a long settlement onto further pages, the total and the notes on the last", async () => {
    const lines = Array.from({ length: 70 }, (_, index) => line(index + 1))
    const pages = pagesOf(await renderSettlementStatement(settlementStatementDocumentOf(statement(lines))))
    assert.equal(pages.length, 2)
    assert.deepEqual(
      pages.flat().filter((text) => text.startsWith("Restaffald")),
      lines.map((row) => row.description),
    )
    assert.ok(!pages[0].includes("I alt DKK") && pages[1].includes("I alt DKK"))
    assert.ok(pages[1].includes("SB-3 · 2/2"))
  })
})
