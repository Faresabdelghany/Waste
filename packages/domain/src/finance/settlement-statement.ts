// What a settlement statement says (#291 slice 25, #292 C25): the document a
// closed Settlement is for its Service Provider, the company settling the
// provider's work by self-billing. It is a pure function of the statement's
// ledger row, which froze the settlement's lines and both parties when the
// statement was issued, and it is written in its project's language, like
// the invoice document it shares a layout with (`InvoiceDocument`, laid out by
// @waste/documents). Every string is spelled from tables here and in
// ../document-text, never through the runtime's Intl.
//
// The provider supplied the work, so it is the seller and heads the page; the
// company is the buyer that issued the statement on its behalf, which the
// closing note says. A settlement carries no VAT (contracts/settlements.ts),
// so neither does the statement: its amounts are net, and the note says so.
// Whether the statement is the provider's legal self-billing invoice, with
// its VAT and the provider's VAT number, is the owner's to decide (#386).
import { documentDate, winAnsi, type DocumentLanguage } from "../document-text"
import { documentAmount, type InvoiceDocument } from "./invoice-document"

/** The parties as they stood when the statement was issued, frozen on it. */
export type SettlementStatementParties = {
  /** The seller: the provider whose work is settled. */
  provider: { legalName: string; registrationNumber: string; country: string }
  /** The buyer, who issues the statement: the company. */
  company: {
    legalName: string
    registrationNumber: string
    vatNumber: string | null
    /** Lines separated by newlines. */
    postalAddress: string | null
  }
  /** The award the work was done under. */
  serviceArea: { code: string; name: string }
}

/** One settled event as the statement froze it: its product's invoice name, its day, and the amounts the settlement priced it at. */
export type SettlementStatementLine = {
  billableEventId: string
  description: string
  serviceDate: string
  quantity: number
  unitPriceMinor: number
  /** Negative on a reversal. */
  netMinor: number
  /** A reversal gives back an earlier event's amount. */
  reversal: boolean
  /** A weight charge's kilograms, the weight its unit price was taken over; null for any other event. */
  weightKg: number | null
}

/** The rows a statement's document is made of: its ledger row and its project's language. */
export type SettlementStatementInput = {
  /** `SB-3`: `settlementStatementLabel` (../numbering). */
  label: string
  language: DocumentLanguage
  currency: string
  /** The day the settlement was closed on its project's clock: the date the statement and its file carry. */
  issuedOn: string
  /** The period's first and last day, both inside it. */
  periodFrom: string
  periodTo: string
  netMinor: number
  lines: readonly SettlementStatementLine[]
  parties: SettlementStatementParties
}

const LABELS = {
  da: {
    title: "Afregning",
    number: "Afregningsnr.",
    date: "Dato",
    period: "Periode",
    serviceArea: "Serviceområde",
    registration: "CVR",
    vatNumber: "Momsnr.",
    columns: ["Beskrivelse", "Dato", "Antal", "Stykpris", "", "Beløb"],
    reversal: (description: string) => `Tilbageførsel: ${description}`,
    weight: (description: string, kg: number) => `${description}, ${kg} kg`,
    total: (currency: string) => `I alt ${currency}`,
    selfBilling: (company: string, provider: string) => `Selvfakturering: udstedt af ${company} på vegne af ${provider}.`,
    net: "Alle beløb er ekskl. moms.",
  },
  en: {
    title: "Settlement statement",
    number: "Statement no.",
    date: "Date",
    period: "Period",
    serviceArea: "Service area",
    registration: "Reg. no.",
    vatNumber: "VAT no.",
    columns: ["Description", "Date", "Qty", "Unit price", "", "Amount"],
    reversal: (description: string) => `Reversal: ${description}`,
    weight: (description: string, kg: number) => `${description}, ${kg} kg`,
    total: (currency: string) => `Total ${currency}`,
    selfBilling: (company: string, provider: string) => `Self-billing: issued by ${company} on behalf of ${provider}.`,
    net: "All amounts exclude VAT.",
  },
} as const

const linesOf = (address: string | null): string[] =>
  (address ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")

/** The statement's document, every string spelled and WinAnsi; throws where its lines do not add up to its total. */
export function settlementStatementDocumentOf(input: SettlementStatementInput): InvoiceDocument {
  const label = LABELS[input.language]
  const amount = (minor: number) => documentAmount(minor, input.currency, input.language)
  const date = (day: string) => documentDate(day, input.language)
  const { provider, company, serviceArea } = input.parties

  const net = input.lines.reduce((sum, line) => sum + line.netMinor, 0)
  if (net !== input.netMinor) throw new Error(`settlementStatementDocumentOf: ${input.label}'s lines' net ${net} is not the statement's ${input.netMinor}`)

  const describe = (line: SettlementStatementLine): string => {
    const weighed = line.weightKg === null ? line.description : label.weight(line.description, line.weightKg)
    return line.reversal ? label.reversal(weighed) : weighed
  }

  const document: InvoiceDocument = {
    title: label.title,
    label: input.label,
    issuedOn: input.issuedOn,
    seller: [provider.legalName, `${label.registration} ${provider.registrationNumber}`, provider.country],
    buyer: [company.legalName, ...linesOf(company.postalAddress), `${label.registration} ${company.registrationNumber}`, ...(company.vatNumber === null ? [] : [`${label.vatNumber} ${company.vatNumber}`])],
    facts: [
      [label.number, input.label],
      [label.date, date(input.issuedOn)],
      [label.period, `${date(input.periodFrom)} – ${date(input.periodTo)}`],
      [label.serviceArea, `${serviceArea.code} ${serviceArea.name}`],
    ],
    columns: [...label.columns],
    lines: input.lines.map((line) => [describe(line), date(line.serviceDate), String(line.quantity), amount(line.unitPriceMinor), "", amount(line.netMinor)]),
    vat: [],
    totals: [[label.total(input.currency), amount(input.netMinor)]],
    payment: [label.selfBilling(company.legalName, provider.legalName), label.net],
    fikLine: null,
  }
  return encoded(document)
}

function encoded(document: InvoiceDocument): InvoiceDocument {
  const pair = ([a, b]: [string, string]): [string, string] => [winAnsi(a), winAnsi(b)]
  return {
    ...document,
    title: winAnsi(document.title),
    label: winAnsi(document.label),
    seller: document.seller.map(winAnsi),
    buyer: document.buyer.map(winAnsi),
    facts: document.facts.map(pair),
    columns: document.columns.map(winAnsi),
    lines: document.lines.map((row) => row.map(winAnsi)),
    totals: document.totals.map(pair),
    payment: document.payment.map(winAnsi),
  }
}
