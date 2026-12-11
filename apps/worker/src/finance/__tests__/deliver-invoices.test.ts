// Invoice delivery (C16 of #291, #378), on the shared local database with a
// tenant of this file's own: an issued invoice is e-mailed to its payer only
// where the project's rule maps `invoice-issued` to a billing template — to
// the payer's billing contact, else its own address — with the document's
// label, amount and due day; a redelivery writes nothing twice; a payer with
// no address is a `failed` delivery that says why; a credit note waits for
// its own rule. The send carries the PDF, which the log-only sender names
// and never renders, and a billing message goes whatever the payer chose
// about service messages. A resend is refused while the latest delivery is
// still being sent.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import type { InvoiceDetail } from "@waste/contracts/invoices"
import { createDb, type Database } from "@waste/db/client"
import { SEND_MESSAGE_QUEUE, type SendMessageData } from "@waste/db/commands/messaging"
import { deliverInvoice } from "@waste/db/commands/invoice-delivery"
import { issueInvoice } from "@waste/db/commands/invoice-writes"
import { newId } from "@waste/db/ids"
import type { Send } from "@waste/db/jobs"
import { customer, customerContact } from "@waste/db/schema/customers"
import { billableEvent, billingRun } from "@waste/db/schema/finance"
import { invoiceDelivery } from "@waste/db/schema/invoice-delivery"
import { message, messageTemplate } from "@waste/db/schema/messaging"
import { notificationRule } from "@waste/db/schema/notifications"
import { deliveriesOf, deliveryReadingsOf } from "@waste/db/shapes/invoice-deliveries"
import { withCompany } from "@waste/db/tenant"
import { aggregateOf } from "@waste/domain/outbox/vocabulary"
import { and, eq } from "drizzle-orm"

import { deliverIssued } from "../deliver-invoices"
import { LogOnlyProvider } from "../../messaging/log-only"
import type { MessagingProvider, OutgoingMessage } from "../../messaging/provider"
import { sendMessage } from "../../messaging/send-message"
import type { RelayedEvent, RelayedJob } from "../../runtime/outbox"
import { jobContext } from "../../__tests__/context"
import { databaseUnderTest, ownerUnderTest } from "../../__tests__/database"
import { dropFinanceTenant, seedFinanceTenant, testId, type FinanceTenant } from "../../__tests__/finance-tenant"

const api = databaseUnderTest()
const owner = ownerUnderTest()
const NOON = new Date("2026-10-06T10:00:00Z")

describe("invoice delivery (C16 of #291)", { skip: api.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let tenant: FinanceTenant
  const lines: string[] = []
  const sent: Array<{ name: string; data: unknown }> = []
  const send: Send = async (name, data) => {
    sent.push({ name, data })
    return testId()
  }
  const context = () => jobContext({ api: pool, send, now: () => NOON, log: (line) => void lines.push(line) })
  const billingTemplate = testId()
  const creditTemplate = testId()

  before(async () => {
    pool = createDb(api.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    tenant = await seedFinanceTenant(pool)
    const { companyId } = tenant
    await withCompany(pool.db, companyId, async (tx) => {
      // The housing association allows no service messages: an invoice is owed whatever it chose.
      await tx.update(customer).set({ email: "kontor@housing.example", serviceMessagesAllowed: false }).where(eq(customer.id, tenant.customers.housing.id))
      await tx.update(customer).set({ email: "anna@anna.example" }).where(eq(customer.id, tenant.customers.anna.id))
      await tx.insert(messageTemplate).values({
        id: billingTemplate,
        companyId,
        projectId: tenant.projects.copenhagen.id,
        name: "Invoice",
        purpose: "billing",
        channel: "email",
        subject: "Faktura {{invoiceNumber}}",
        body: "Kære {{recipientName}}, faktura {{invoiceNumber}} på {{invoiceAmount}} forfalder {{dueDate}}.",
        status: "active",
      })
      // A credit note has no due day, so its template names none.
      await tx.insert(messageTemplate).values({ id: creditTemplate, companyId, projectId: tenant.projects.copenhagen.id, name: "Credit note", purpose: "billing", channel: "email", subject: "Kreditnota {{invoiceNumber}}", body: "{{invoiceNumber}}: {{invoiceAmount}}.", status: "active" })
    })
  })
  after(async () => {
    if (tenant !== undefined) await dropFinanceTenant(pool, ownerPool, tenant.companyId)
    await pool?.close()
    await ownerPool?.close()
  })

  /** One invoice of 400.00 DKK + 25 % VAT to the customer, through the commands' door: a manual event, a run, the document. */
  const issue = async (customerId: string, kind: "invoice" | "credit-note" = "invoice", credits?: InvoiceDetail): Promise<InvoiceDetail> =>
    await withCompany(pool.db, tenant.companyId, async (tx) => {
      const projectId = tenant.projects.copenhagen.id
      const agreementId = customerId === tenant.customers.housing.id ? tenant.agreements.housing.id : tenant.agreements.anna.id
      if (kind === "credit-note" && credits !== undefined) {
        return await issueInvoice(tx, {
          companyId: tenant.companyId,
          draft: { projectId, kind, customerId, currency: "DKK", issuedOn: "2026-10-06", dueOn: "2026-10-06", periodFrom: null, periodTo: null, billingRunId: null, creditsInvoiceId: credits.id, creditReason: "duplicate", creditNote: null, issuedBy: tenant.users.olivia.id, paymentReferenceScheme: "none" },
          lines: credits.lines.map((line) => ({ billableEventId: null, creditsLineId: line.id, description: line.description, productId: line.productId, serviceDate: line.serviceDate, quantity: line.quantity, unitPriceMinor: line.unitPriceMinor, netMinor: -line.netMinor, vatPercent: line.vatPercent, vatMinor: -line.vatMinor })),
          newId,
          now: () => NOON,
        })
      }
      const eventId = newId()
      await tx.insert(billableEvent).values({ id: eventId, companyId: tenant.companyId, projectId, kind: "manual", serviceDate: "2026-10-05", agreementId, productId: tenant.products.residual.id, quantity: 1, unitPriceMinor: 40_000, netMinor: 40_000, vatPercent: 25, vatMinor: 10_000, currency: "DKK", createdBy: tenant.users.olivia.id, overrideReason: "Agreed by phone" })
      const [run] = await tx
        .insert(billingRun)
        .values({ id: newId(), companyId: tenant.companyId, projectId, periodFrom: "2026-10-05", periodTo: "2026-10-05", status: "completed", requestedBy: tenant.users.olivia.id, completedAt: NOON, eventCount: 1, invoiceCount: 1, excludedCustomerCount: 0, netMinor: 40_000, vatMinor: 10_000 })
        .returning({ id: billingRun.id })
      return await issueInvoice(tx, {
        companyId: tenant.companyId,
        draft: { projectId, kind: "invoice", customerId, currency: "DKK", issuedOn: "2026-10-06", dueOn: "2026-11-05", periodFrom: "2026-10-05", periodTo: "2026-10-05", billingRunId: run.id, creditsInvoiceId: null, creditReason: null, creditNote: null, issuedBy: null, paymentReferenceScheme: "none" },
        lines: [{ billableEventId: eventId, creditsLineId: null, description: "Restaffald 240 L · 2026-10-05", productId: tenant.products.residual.id, serviceDate: "2026-10-05", quantity: 1, unitPriceMinor: 40_000, netMinor: 40_000, vatPercent: 25, vatMinor: 10_000 }],
        newId,
        now: () => NOON,
      })
    })

  const issuedEvent = (document: InvoiceDetail): RelayedEvent<"invoice-issued"> =>
    ({
      id: testId(),
      companyId: tenant.companyId,
      projectId: tenant.projects.copenhagen.id,
      kind: "invoice-issued",
      aggregateKind: aggregateOf("invoice-issued"),
      aggregateId: document.id,
      occurredAt: NOON.toISOString(),
      payload: document as unknown as RelayedJob["payload"],
      publishedAt: null,
      createdAt: NOON.toISOString(),
      updatedAt: NOON.toISOString(),
    }) as RelayedEvent<"invoice-issued">

  const deliveries = (invoiceId: string) => withCompany(pool.db, tenant.companyId, (tx) => deliveriesOf(tx, tenant.companyId, invoiceId))
  const reading = async (invoiceId: string) => (await withCompany(pool.db, tenant.companyId, (tx) => deliveryReadingsOf(tx, tenant.companyId, [invoiceId]))).get(invoiceId) ?? null
  const messageOf = async (id: string) => (await withCompany(pool.db, tenant.companyId, (tx) => tx.select().from(message).where(and(eq(message.companyId, tenant.companyId), eq(message.id, id)))))[0]

  /** A provider that sends nothing and keeps what it was handed, rendering every attachment as a real provider would. */
  const keeping = () => {
    const handed: Array<OutgoingMessage & { files: Array<{ fileName: string; contentType: string; bytes: Uint8Array }> }> = []
    const provider: MessagingProvider = {
      name: "keeping",
      send: async (outgoing) => {
        const files = await Promise.all(outgoing.attachments.map(async (file) => ({ fileName: file.fileName, contentType: file.contentType, bytes: await file.render() })))
        handed.push({ ...outgoing, files })
        return { providerMessageId: `keeping-${outgoing.id}` }
      },
    }
    return { provider, handed }
  }

  test("a project with no rule for the notice e-mails nothing and writes nothing", async () => {
    const invoice = await issue(tenant.customers.housing.id)
    const before = sent.length
    const outcome = await deliverIssued(issuedEvent(invoice), context())
    assert.equal(outcome.kind, "not-delivered")
    assert.deepEqual(await deliveries(invoice.id), [])
    assert.equal(sent.length, before, "no job")
    assert.equal(await reading(invoice.id), null, "never delivered")
    assert.match(lines.at(-1) ?? "", /not e-mailed: This project e-mails no invoices/)
  })

  test("with a rule, an issued invoice is queued to the payer's address with its number, amount and due day, once however often the event comes, and is sent with its PDF", async () => {
    await withCompany(pool.db, tenant.companyId, (tx) => tx.insert(notificationRule).values({ companyId: tenant.companyId, projectId: tenant.projects.copenhagen.id, event: "invoice-issued", templateId: billingTemplate }))
    const invoice = await issue(tenant.customers.housing.id)
    const event = issuedEvent(invoice)
    const first = await deliverIssued(event, context())
    assert.equal(first.kind, "delivered")
    assert.ok(first.kind === "delivered" && first.messageId !== null)
    const queued = await messageOf(first.messageId)
    assert.equal(queued.recipient, "kontor@housing.example")
    assert.equal(queued.purpose, "billing")
    assert.equal(queued.subject, `Faktura ${invoice.label}`)
    assert.match(queued.body, new RegExp(`faktura ${invoice.label} på 500,00 DKK forfalder 05\\.11\\.2026`))
    assert.equal(queued.sourceEventId, event.id)
    const job = sent.findLast((candidate) => candidate.name === SEND_MESSAGE_QUEUE)
    assert.deepEqual(job?.data, { companyId: tenant.companyId, messageId: first.messageId })

    const again = await deliverIssued(event, context())
    assert.deepEqual(again, first, "a redelivery answers the first delivery")
    const [delivery, ...rest] = await deliveries(invoice.id)
    assert.deepEqual(rest, [])
    assert.deepEqual([delivery.trigger, delivery.status, delivery.recipient, delivery.messageId, delivery.reason, delivery.sentAt], ["issued", "sending", "kontor@housing.example", first.messageId, null, null])
    assert.equal(await reading(invoice.id), "sending")

    // The send: the payer allows no service messages, and an invoice is owed all the same; the provider is handed the PDF.
    const { provider, handed } = keeping()
    assert.equal(await sendMessage(job?.data as SendMessageData, { ...context(), messaging: provider }), "sent")
    const [outgoing] = handed
    assert.deepEqual(outgoing.files.map((file) => [file.fileName, file.contentType]), [[`${invoice.label}.pdf`, "application/pdf"]])
    assert.equal(Buffer.from(outgoing.files[0].bytes.subarray(0, 5)).toString("latin1"), "%PDF-")
    const [after] = await deliveries(invoice.id)
    assert.equal(after.status, "sent")
    assert.equal(after.sentAt, NOON.toISOString())
    assert.equal(await reading(invoice.id), "sent")
  })

  test("reads the document from its row, not the payload: an event written before the Invoice carried `delivery` is delivered all the same", async () => {
    const invoice = await issue(tenant.customers.anna.id)
    const { delivery: _dropped, ...older } = invoice
    const event = { ...issuedEvent(invoice), payload: older as unknown as RelayedJob["payload"] }
    const delivered = await deliverIssued(event, context())
    assert.ok(delivered.kind === "delivered" && delivered.messageId !== null)
  })

  test("the log-only sender names the attachment and renders nothing", async () => {
    const said: string[] = []
    const files = [{ fileName: "INV-1.pdf", contentType: "application/pdf", render: async () => assert.fail("the log-only sender renders no document") }]
    await new LogOnlyProvider((line) => void said.push(line)).send({ id: "m", channel: "email", to: "kontor@housing.example", subject: "s", body: "b", attachments: files })
    assert.match(said[0], /with INV-1\.pdf, not sent$/)
  })

  test("the payer's active billing contact with an address takes it over the payer's own; a payer with no address is a failed delivery that says why", async () => {
    const billing = testId()
    await withCompany(pool.db, tenant.companyId, (tx) =>
      tx.insert(customerContact).values([
        { id: testId(), companyId: tenant.companyId, customerId: tenant.customers.anna.id, name: "Old", role: "billing", email: "old@anna.example", status: "inactive" },
        { id: billing, companyId: tenant.companyId, customerId: tenant.customers.anna.id, name: "Bogholderi", role: "billing", email: "bogholderi@anna.example", status: "active" },
      ]),
    )
    const invoice = await issue(tenant.customers.anna.id)
    const delivered = await deliverIssued(issuedEvent(invoice), context())
    assert.ok(delivered.kind === "delivered" && delivered.messageId !== null)
    const [delivery] = await deliveries(invoice.id)
    assert.deepEqual([delivery.contactId, delivery.recipient], [billing, "bogholderi@anna.example"])

    // The housing association loses its address and has no billing contact.
    const unreachable = await issue(tenant.customers.housing.id)
    await withCompany(pool.db, tenant.companyId, (tx) => tx.update(customer).set({ email: null }).where(eq(customer.id, tenant.customers.housing.id)))
    const failed = await deliverIssued(issuedEvent(unreachable), context())
    assert.ok(failed.kind === "delivered" && failed.messageId === null && failed.refusal !== null)
    const [row] = await deliveries(unreachable.id)
    assert.equal(row.status, "failed")
    assert.equal(row.messageId, null)
    assert.equal(row.reason, failed.refusal.sentence)
    assert.equal(await reading(unreachable.id), "failed")
    assert.match(lines.at(-1) ?? "", / failed: /)
    await withCompany(pool.db, tenant.companyId, (tx) => tx.update(customer).set({ email: "kontor@housing.example" }).where(eq(customer.id, tenant.customers.housing.id)))
  })

  test("a credit note is e-mailed only where its own notice has a rule", async () => {
    const invoice = await issue(tenant.customers.housing.id)
    const note = await issue(tenant.customers.housing.id, "credit-note", invoice)
    const outcome = await deliverIssued(issuedEvent(note), context())
    assert.ok(outcome.kind === "not-delivered")
    assert.match(outcome.refusal.sentence, /e-mails no credit notes/)
    await withCompany(pool.db, tenant.companyId, (tx) => tx.insert(notificationRule).values({ companyId: tenant.companyId, projectId: tenant.projects.copenhagen.id, event: "credit-note-issued", templateId: creditTemplate }))
    const delivered = await deliverIssued(issuedEvent(note), context())
    assert.ok(delivered.kind === "delivered" && delivered.messageId !== null)
    const queued = await messageOf(delivered.messageId)
    assert.deepEqual([queued.subject, queued.body], [`Kreditnota ${note.label}`, `${note.label}: -500,00 DKK.`])
  })

  test("a resend is refused while the latest delivery is being sent, and queued once it has been sent, to the contact named", async () => {
    const invoice = await issue(tenant.customers.housing.id)
    const first = await deliverIssued(issuedEvent(invoice), context())
    assert.ok(first.kind === "delivered" && first.messageId !== null)
    const resend = (contactId?: string) =>
      withCompany(pool.db, tenant.companyId, (tx) =>
        deliverInvoice(tx, send, { companyId: tenant.companyId, invoiceId: invoice.id, trigger: "resend", requestedBy: tenant.users.olivia.id, ...(contactId === undefined ? {} : { contactId }), id: newId(), messageId: newId() }),
      )
    const refused = await resend()
    assert.ok(refused.kind === "not-delivered")
    assert.equal(refused.refusal.sentence, `${invoice.label} is being sent; send it again once that delivery has been sent or has failed`)

    await sendMessage({ companyId: tenant.companyId, messageId: first.messageId }, { ...context(), messaging: keeping().provider })
    const contact = testId()
    await withCompany(pool.db, tenant.companyId, (tx) => tx.insert(customerContact).values({ id: contact, companyId: tenant.companyId, customerId: tenant.customers.housing.id, name: "Driftschef", role: "operations", email: "drift@housing.example", status: "active" }))
    const again = await resend(contact)
    assert.ok(again.kind === "delivered" && again.messageId !== null)
    const history = await deliveries(invoice.id)
    assert.deepEqual(history.map((row) => [row.trigger, row.status, row.recipient, row.requestedBy]), [
      ["issued", "sent", "kontor@housing.example", null],
      ["resend", "sending", "drift@housing.example", tenant.users.olivia.id],
    ])
    const rows = await withCompany(pool.db, tenant.companyId, (tx) => tx.select({ id: invoiceDelivery.id }).from(invoiceDelivery).where(eq(invoiceDelivery.invoiceId, invoice.id)))
    assert.equal(rows.length, 2)
  })
})
