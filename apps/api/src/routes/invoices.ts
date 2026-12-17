// The Invoice as the office reads and corrects it (Issue #112 §3, §5;
// ADR-0003): "an issued customer financial document" (CONTEXT.md). `GET
// /invoices` lists the documents, `GET /invoices/:id` reads one with its
// lines by position and the credit notes naming it, and `POST
// /invoices/:id/credit-notes` issues a credit note against it. No patch and
// no delete: "invoice number and original issued content are immutable", the
// row is a ledger's, and a correction is a credit note — itself an Invoice,
// of `kind = credit-note`, from the same series under its own prefix.
//
// A credit is by quantity, never by amount (§7.25): full — `lines: "all"`,
// every line by what remains of it — or partial, the named lines by the
// named quantities, each held to a line of this invoice (400 at
// `lines.N.lineId`) and to what remains of it after the credit notes already
// issued (400 at `lines.N.quantity`, `Only 2 of 5 remain to credit on line
// 3`). Each credit line copies the original's text, product, service date,
// unit price and rate, its quantity the credited one, its net and VAT
// negative, `creditsLineId` the original. A reversal's line — negative, the
// consumer's correction of an invoiced pickup — already gives the charge
// back and is not credited: `"all"` leaves it out and a body naming it is
// refused, since crediting a negative line would credit the customer twice.
// The invoice's own state is judged first: a credit note is not credited
// (409), and an invoice with nothing left to credit is 409 naming it. The
// events behind the credited lines stay `invoiced`: a credit corrects the
// document, not the occurrence, and what should have been charged instead is
// a new event. The credit note takes the next number of the company's
// series, `issuedOn` today on the project's clock, `dueOn` the same day, and
// `invoice-issued` is emitted with it (@waste/db/commands/invoice-writes).
//
// The rule "at most what remains" is the API's, so it is held under a row
// lock and read afterwards (`@waste/db/commands/shared`). The invoice itself is a ledger
// row the API role may not lock: `appendOnly` revokes UPDATE from it, and
// `SELECT … FOR UPDATE` needs UPDATE on the table. So the command takes the
// lock of the invoice's parent, the billing run that issued it (a
// `timestamps` row), and reads the lines and the quantities already credited
// underneath it — coarser than the invoice, since a run's invoices then
// credit one at a time, which a correction can bear; the invoice row itself
// never changes, so reading it before the lock is safe, and the run's id is
// what the lock is taken on.
//
// `GET /invoices/:id/document` (#291 C5) answers a document's PDF, made of
// the rows as issued (`@waste/db/commands/invoice-document`) by the domain's
// model and `@waste/documents`' renderer, whose same bytes for the same rows
// are its ETag. The renderer — pdf-lib behind it — is imported inside the
// handler alone, so no other route and no boot holds it (#134's 256 MiB).
//
// `GET /invoices/:id/deliveries` and `POST /invoices/:id/deliveries` (#291
// C16) are a document's e-mails to its payer: the worker's `invoice-delivery`
// consumer delivers each document as it is issued, where the project's rule
// maps its notice to a billing template, and the office sends one again —
// through the same `deliverInvoice` (@waste/db/commands/invoice-delivery),
// in the request's transaction, so a refused resend writes nothing. Every
// document carries `delivery`, how its latest delivery stands.
//
// Every statement carries the tenant and `inProjects`; the grant is
// `commercial.invoices`, `view` to read, `create` to issue a credit note or
// send a document again.
import { createHash } from "node:crypto"

import { CreditNoteCreate, Invoice, InvoiceDelivery, InvoiceDeliveryCreate, InvoiceDeliveryHistory, InvoiceDetail, InvoiceListQuery } from "@waste/contracts/invoices"
import { Page } from "@waste/contracts/pagination"
import type { ProblemFieldError } from "@waste/contracts/problem"
import type { Tx } from "@waste/db/client"
import { deliverInvoice } from "@waste/db/commands/invoice-delivery"
import { invoiceDocumentInputOf } from "@waste/db/commands/invoice-document"
import { billingRun, invoice, invoiceLine } from "@waste/db/schema/finance"
import { invoiceDocumentOf } from "@waste/domain/finance/invoice-document"
import { vatOf } from "@waste/domain/finance/money"
import { and, eq, gte, inArray, lte, sum } from "drizzle-orm"
import { newId } from "@waste/db/ids"
import { issueInvoice, type LineDraft } from "@waste/db/commands/invoice-writes"
import { deliveriesOf, deliveryReadingsOf } from "@waste/db/shapes/invoice-deliveries"
import { invoiceDetailOf, invoiceOf, labelOf, linesOf, standingsOf, type InvoiceRow, type LineRow } from "@waste/db/shapes/invoices"
import { Refused } from "@waste/domain/refusal"
import { lockRow } from "@waste/db/commands/shared"
import { projectToday } from "@waste/db/query/project-clock"
import { requireProject } from "../auth/projects"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { mapPage, pageAt } from "../pagination"
import { describeProblem, invalidRequest, problem, WORKER_QUEUE_MISSING } from "../problem"
import { getInvoice, listInvoices } from "./billing-shapes"
import { requireCustomer } from "./references"

const MODULE = "commercial.invoices"

const InvoicePage = Page(Invoice)

/** What a credit note against a credit note is told. */
export const CREDIT_NOTE_NOT_CREDITED = "A credit note is not credited; issue a new one against the invoice"

/** What a credit note against an invoice with nothing left to credit is told. */
export const fullyCredited = (label: string): string => `Invoice ${label} is fully credited`

/** What a body naming a line that is not this invoice's is told, at `lines.N.lineId`. */
export const NOT_A_LINE = "Not a line of this invoice"

/** What a body naming a reversal's line is told, at `lines.N.lineId`: a negative line gives the charge back already. */
export const REVERSAL_LINE_NOT_CREDITED = "A reversal's line is not credited; it already gives the charge back"

/** What a body crediting more of a line than remains is told, at `lines.N.quantity`. */
export const onlyRemain = (remaining: number, quantity: number, position: number): string => `Only ${remaining} of ${quantity} remain to credit on line ${position}`

type Creditable = { line: LineRow; remaining: number }

/**
 * The quantity already credited of each line, by line: the credit lines of
 * every credit note naming this invoice's lines, summed. One statement; a
 * line nothing credited yet is not in the answer.
 */
async function creditedOf(tx: Tx, companyId: string, lines: readonly LineRow[]): Promise<Map<string, number>> {
  if (lines.length === 0) return new Map()
  const rows = await tx
    .select({ creditsLineId: invoiceLine.creditsLineId, credited: sum(invoiceLine.quantity) })
    .from(invoiceLine)
    .where(
      and(
        eq(invoiceLine.companyId, companyId),
        inArray(
          invoiceLine.creditsLineId,
          lines.map((line) => line.id),
        ),
      ),
    )
    .groupBy(invoiceLine.creditsLineId)
  return new Map(rows.map((row) => [row.creditsLineId ?? "", Number(row.credited ?? 0)]))
}

function creditLine(original: LineRow, quantity: number): LineDraft {
  const netMinor = -(original.unitPriceMinor * quantity)
  return {
    billableEventId: null,
    creditsLineId: original.id,
    description: original.description,
    productId: original.productId,
    serviceDate: original.serviceDate,
    quantity,
    unitPriceMinor: original.unitPriceMinor,
    netMinor,
    vatPercent: original.vatPercent,
    vatMinor: vatOf(netMinor, original.vatPercent),
  }
}

/**
 * The lines a credit note credits, by position: for `"all"`, every
 * creditable line with something left, by what remains; for a list, the
 * named lines by the named quantities, every refusal listed in one 400 — a
 * line that is not this invoice's, a reversal's line, a quantity above what
 * remains — so a client mending one is not told about the next on its next
 * try. A list naming nothing creditable (every line exhausted) is refused
 * line by line, since the caller chose the lines.
 */
function creditedLines(creditable: readonly Creditable[], body: CreditNoteCreate["lines"]): LineDraft[] {
  if (body === "all") return creditable.filter(({ remaining }) => remaining > 0).map(({ line, remaining }) => creditLine(line, remaining))
  const byId = new Map(creditable.map((entry) => [entry.line.id, entry]))
  const errors: ProblemFieldError[] = []
  const drafts: { position: number; draft: LineDraft }[] = []
  for (const [index, entry] of body.entries()) {
    const found = byId.get(entry.lineId)
    if (found === undefined) {
      errors.push({ path: `lines.${index}.lineId`, message: NOT_A_LINE })
      continue
    }
    if (found.line.netMinor < 0) {
      errors.push({ path: `lines.${index}.lineId`, message: REVERSAL_LINE_NOT_CREDITED })
      continue
    }
    if (entry.quantity > found.remaining) {
      errors.push({ path: `lines.${index}.quantity`, message: onlyRemain(found.remaining, found.line.quantity, found.line.position) })
      continue
    }
    drafts.push({ position: found.line.position, draft: creditLine(found.line, entry.quantity) })
  }
  if (errors.length > 0) throw invalidRequest("body", errors)
  return drafts.sort((a, b) => a.position - b.position).map(({ draft }) => draft)
}

const problems = {
  404: describeProblem("No invoice with that id in the projects this account works in."),
}

export function invoiceRoutes(deps: RouteDeps) {
  const { now, jobs } = deps
  /** How each document stands on its project's day (#291 C6), the clock read once for the request. */
  const standings = (tx: Tx, companyId: string, rows: readonly InvoiceRow[]) => {
    const at = now()
    return standingsOf(tx, companyId, rows, (projectId) => projectToday(tx, { companyId, projectId }, () => at)())
  }

  return routes(deps)
    .get(
      "/invoices",
      {
        operationId: "listInvoices",
        summary: "The invoices and credit notes of the caller's projects",
        description:
          "One page of documents, oldest first (ids are time-ordered, so a cursor over them is a cursor over numbering order), from the projects the caller works in — an account that works in none reads an empty page. `projectId` narrows it to one of those projects; naming another is refused. `kind` is `invoice` or `credit-note`; `customerId` one payer's documents, held to a customer of this company (400 on the query); `billingRunId` the invoices one run issued; `creditsInvoiceId` the credit notes naming one invoice; `from` and `to` a window over `issuedOn`, both inclusive (`to` on or after `from`). Hand `nextCursor` back as `cursor` for the next page.",
        module: MODULE,
        action: "view",
        query: InvoiceListQuery,
        invalid: ["a filter is malformed", "the window runs backwards", "`projectId` is not a project this account works in", "`customerId` is not a customer of this company"],
        responses: {
          200: describeJson("One page of documents.", InvoicePage),
        },
      },
      async (c) => {
        const { limit, cursor, projectId, kind, customerId, billingRunId, creditsInvoiceId, from, to } = c.req.valid("query")
        const at = pageAt({ cursor, limit })
        const tx = c.get("tx")
        const principal = c.get("principal")
        if (projectId !== undefined) requireProject(principal, projectId, "projectId", "query")
        if (customerId !== undefined) await requireCustomer(tx, principal.companyId, customerId, "customerId", "query")
        const page = await listInvoices(
          tx,
          principal,
          at,
          projectId === undefined ? undefined : eq(invoice.projectId, projectId),
          kind === undefined ? undefined : eq(invoice.kind, kind),
          customerId === undefined ? undefined : eq(invoice.customerId, customerId),
          billingRunId === undefined ? undefined : eq(invoice.billingRunId, billingRunId),
          creditsInvoiceId === undefined ? undefined : eq(invoice.creditsInvoiceId, creditsInvoiceId),
          from === undefined ? undefined : gte(invoice.issuedOn, from),
          to === undefined ? undefined : lte(invoice.issuedOn, to),
        )
        const standing = await standings(tx, principal.companyId, page.items)
        const delivered = await deliveryReadingsOf(
          tx,
          principal.companyId,
          page.items.map((row) => row.id),
        )
        return c.json(mapPage(page, (row) => invoiceOf(row, standing.get(row.id), delivered.get(row.id) ?? null)))
      },
    )
    .get(
      "/invoices/:id",
      {
        operationId: "getInvoice",
        summary: "One document with its lines and the credit notes naming it",
        description:
          "One invoice or credit note of a project the caller works in, as issued and never changed: the document, its lines by position — each charging for one billable event or crediting one line of the invoice it corrects, with the frozen text and the amounts as issued — and the credit notes that credit it, in numbering order (none on a credit note). A document of another company, or of a project this account does not work in, is a document that does not exist here.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The document, its lines and its credit notes.", InvoiceDetail),
          ...problems,
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await getInvoice(tx, principal, id)
        const standing = await standings(tx, principal.companyId, [row])
        return c.json(await invoiceDetailOf(tx, principal.companyId, row, standing.get(row.id)))
      },
    )
    .get(
      "/invoices/:id/document",
      {
        operationId: "getInvoiceDocument",
        summary: "One document as its PDF",
        description:
          "The invoice or credit note as the file its payer is sent (#291 C5): A4, the seller and the payer as they stood when it was issued, its facts, its lines, the VAT per rate, its totals, and on an invoice how to pay it — the bank account and, under a FIK scheme, the FI card's code line. In Danish for a Danish project, in English otherwise. Made of the rows as issued, so the same document answers the same bytes, whose sha256 is the ETag; `If-None-Match` with it answers 304. Inline, named by the document's label.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: { description: "The PDF.", content: { "application/pdf": { schema: { type: "string" as const, format: "binary" } } } },
          304: { description: "The ETag named is the document's: nothing has changed, since nothing can." },
          ...problems,
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await getInvoice(tx, principal, id)
        const model = invoiceDocumentOf(await invoiceDocumentInputOf(tx, principal.companyId, row))
        const { renderInvoiceDocument } = await import("@waste/documents/invoice")
        const bytes = await renderInvoiceDocument(model)
        const etag = `"${createHash("sha256").update(bytes).digest("hex")}"`
        if (c.req.header("If-None-Match") === etag) return c.body(null, 304, { etag })
        return c.body(bytes, 200, {
          "content-type": "application/pdf",
          "content-disposition": `inline; filename="${labelOf(row)}.pdf"`,
          etag,
          "cache-control": "private, no-cache",
        })
      },
    )
    .get(
      "/invoices/:id/deliveries",
      {
        operationId: "listInvoiceDeliveries",
        summary: "A document's deliveries",
        description:
          "Every e-mail of one invoice or credit note to its payer (#291 C16), oldest first: the one the worker queued as it was issued (`trigger = issued`) and every one the office sent again (`resend`, naming who asked). Each says the message it was queued as, the contact person and the address it went to, and how it stands, read from the message: `sending` while the worker has it, `sent` with the instant, or `failed` with why — the message failed past its attempts, or none could be queued (`messageId` null: no e-mail address, an inactive template or contact person). A document of a project that maps no billing template to its notice has none.",
        module: MODULE,
        action: "view",
        params: IdParam,
        responses: {
          200: describeJson("The deliveries, oldest first.", InvoiceDeliveryHistory),
          ...problems,
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const tx = c.get("tx")
        const principal = c.get("principal")
        await getInvoice(tx, principal, id)
        return c.json({ items: await deliveriesOf(tx, principal.companyId, id) })
      },
    )
    .post(
      "/invoices/:id/deliveries",
      {
        operationId: "createInvoiceDelivery",
        summary: "Send a document again",
        description:
          "E-mails an invoice or credit note to its payer again (#291 C16), with the document as a PDF, through the template the project's notification rule maps its notice to (`invoice-issued`, `credit-note-issued`): to the contact person named (`contactId`, one of the payer's), or where it goes as it is issued — the payer's oldest active billing contact with an e-mail address, else the payer's own. The template is rendered now with the document's number, amount and due day, and the message is queued for the worker; the delivery is answered `sending`. A billing message is owed whatever the payer chose about service messages. Refused while the document's latest delivery is still being sent (409), where the project maps no billing template to the notice (409), where the template or the contact person is inactive or the recipient has no e-mail address (409); a refusal writes nothing. An append: no `Location`, read it in the document's deliveries.",
        module: MODULE,
        action: "create",
        params: IdParam,
        body: InvoiceDeliveryCreate,
        invalid: ["the body names a member the server owns, or a contact person who is not the payer's"],
        responses: {
          201: describeJson("The delivery as it was queued.", InvoiceDelivery),
          ...problems,
          409: describeProblem("The latest delivery is still being sent, the project e-mails no such document, the template or the contact person is inactive, or the recipient has no e-mail address; the detail says which."),
          503: describeProblem(`No worker has started on this database yet, so the send queue is not there (${JSON.stringify(WORKER_QUEUE_MISSING)}); nothing was written.`),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const body: InvoiceDeliveryCreate = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const row = await getInvoice(tx, principal, id)
        const delivered = await deliverInvoice(tx, jobs.send, {
          companyId: principal.companyId,
          invoiceId: row.id,
          trigger: "resend",
          requestedBy: principal.user.id,
          ...(body.contactId === undefined ? {} : { contactId: body.contactId }),
          id: newId(),
          messageId: newId(),
        })
        // A refusal is answered, and the request's transaction takes back whatever was written.
        if (delivered.kind === "not-delivered") throw new Refused(delivered.refusal)
        if (delivered.refusal !== null) throw new Refused(delivered.refusal)
        const history = await deliveriesOf(tx, principal.companyId, row.id)
        const answer = history.find((delivery) => delivery.id === delivered.deliveryId)
        if (answer === undefined) throw new Error(`createInvoiceDelivery: delivery ${delivered.deliveryId} was not read back`)
        return c.json(answer, 201)
      },
    )
    .post(
      "/invoices/:id/credit-notes",
      {
        operationId: "createCreditNote",
        summary: "Issue a credit note against an invoice",
        description:
          "Issues an Invoice of `kind = credit-note` against an invoice of `kind = invoice` — a credit note is not credited (409, `A credit note is not credited; issue a new one against the invoice`) — with a `reason` and a `note`. Full, `lines: \"all\"`, credits every line by what remains of it after the credit notes already issued; partial, `lines: [{ lineId, quantity }]`, credits the named lines by the named quantities, each a line of this invoice (400 at `lines.N.lineId`, `Not a line of this invoice`), each once, and each at most what remains of it (400 at `lines.N.quantity`, `Only 2 of 5 remain to credit on line 3`); every refusal is listed in one 400. A reversal's line — negative, the consumer's correction of an invoiced pickup — already gives the charge back and is not credited: `\"all\"` leaves it out and a body naming it is refused (400 at `lines.N.lineId`). An invoice with nothing left to credit is refused (409, `Invoice INV-26007188 is fully credited`). Each credit line copies the original's text, product, service date, unit price and VAT rate, its `quantity` the credited one, its `netMinor` and `vatMinor` negative, `creditsLineId` the original; the lines follow the originals' positions. The credit note takes the next number of the company's series (`CN-<n>`), `issuedOn` today on the project's clock, `dueOn` the same day, its totals the lines' sums, zero or negative; `invoice-issued` is emitted with it in the same transaction, carrying the credit note with its lines as `GET /invoices/{id}` answers it. The events behind the credited lines stay `invoiced`: a credit corrects the document, not the occurrence, and what should have been charged instead is a new event. Under the row lock of the run that issued the invoice, since an invoice is a ledger row the API role may not lock; the quantities already credited are read underneath it, so two credit notes against one invoice take turns.",
        module: MODULE,
        action: "create",
        params: IdParam,
        body: CreditNoteCreate,
        invalid: ["the body is missing the reason or the lines, names a member the server owns, names a line twice, names a line that is not this invoice's or is a reversal's, or credits more of a line than remains — each at the field that is wrong"],
        responses: {
          201: describeCreated("The credit note as issued, with its lines; read at `/invoices/{id}`.", InvoiceDetail),
          ...problems,
          409: describeProblem("The document is a credit note, or the invoice is fully credited; the detail says which."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const body: CreditNoteCreate = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        // The invoice row never changes, so it is read before the lock; what moves under it — the credit lines naming its lines — is read after.
        const current = await getInvoice(tx, principal, id)
        if (current.kind !== "invoice" || current.billingRunId === null) throw problem(409, { detail: CREDIT_NOTE_NOT_CREDITED })
        await lockRow(tx, billingRun, { companyId: principal.companyId, id: current.billingRunId })
        const lines = await linesOf(tx, principal.companyId, current.id)
        const credited = await creditedOf(tx, principal.companyId, lines)
        // A reversal's line has nothing to credit: it is the credit.
        const creditable: Creditable[] = lines.map((line) => ({ line, remaining: line.netMinor < 0 ? 0 : line.quantity - (credited.get(line.id) ?? 0) }))
        if (creditable.every(({ remaining }) => remaining <= 0)) throw problem(409, { detail: fullyCredited(labelOf(current)) })
        const drafts = creditedLines(creditable, body.lines)
        const at = now()
        const today = await projectToday(tx, { companyId: principal.companyId, projectId: current.projectId }, () => at)()
        const issued = await issueInvoice(tx, {
          companyId: principal.companyId,
          draft: {
            projectId: current.projectId,
            kind: "credit-note",
            customerId: current.customerId,
            currency: current.currency,
            issuedOn: today,
            dueOn: today,
            periodFrom: null,
            periodTo: null,
            billingRunId: null,
            creditsInvoiceId: current.id,
            creditReason: body.reason,
            creditNote: body.note ?? null,
            issuedBy: principal.user.id,
            // Nobody pays a credit note, so it carries no reference (#291 C4).
            paymentReferenceScheme: "none",
          },
          lines: drafts,
          newId,
          now: () => at,
        })
        return created(c, "/invoices", issued)
      },
    )
}
