// A message sent (#291 C15), on the shared local database with a tenant of
// this file's own: `queueStaffMessage` writes the row `queued` to the user
// account's address and sends the job in its transaction, once per event and
// account; the job sends it through the provider and records it `sent`; a
// failing provider is tried again until the last attempt marks it `failed`; a
// message no longer queued writes nothing; and the log-only sender sends
// nothing and logs the address masked.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import type { Database } from "@waste/db/client"
import { createDb } from "@waste/db/client"
import { queueStaffMessage, SEND_MESSAGE_QUEUE, type SendMessageData } from "@waste/db/commands/messaging"
import type { Send } from "@waste/db/jobs"
import { userAccount } from "@waste/db/schema/access"
import { message } from "@waste/db/schema/messaging"
import { withCompany } from "@waste/db/tenant"
import { eq } from "drizzle-orm"

import { JOBS } from "../../jobs"
import { MAX_ATTEMPTS, sendMessage } from "../send-message"
import { LogOnlyProvider } from "../log-only"
import type { MessagingProvider, OutgoingMessage } from "../provider"
import { messagingProviderFromEnv } from "../select"
import { at, dropConsumerTenant, seedConsumerTenant, testId, type ConsumerTenant } from "../../__tests__/consumer-fixtures"
import { jobContext } from "../../__tests__/context"
import { databaseUnderTest, ownerUnderTest } from "../../__tests__/database"

const api = databaseUnderTest()
const owner = ownerUnderTest()

function scripted(answers: Array<"ok" | Error>): MessagingProvider & { handed: OutgoingMessage[] } {
  const handed: OutgoingMessage[] = []
  return {
    name: "scripted",
    handed,
    send: async (outgoing) => {
      handed.push(outgoing)
      const answer = answers.shift() ?? "ok"
      if (answer instanceof Error) throw answer
      return { providerMessageId: `scripted-${handed.length}` }
    },
  }
}

describe("messaging.send", { skip: api.skip || owner.skip }, () => {
  let pool: Database
  let ownerPool: Database
  let tenant: ConsumerTenant
  const NOW = at("13:30")
  const lines: string[] = []
  const sent: Array<{ name: string; data: unknown }> = []
  const send: Send = async (name, data) => {
    sent.push({ name, data })
    return testId()
  }
  const log = (line: string) => void lines.push(line)
  const context = (messaging: MessagingProvider) => jobContext({ api: pool, now: () => NOW, log, messaging })
  let address: string

  const SUBJECT = "Ticket TCK-41 assigned to you"
  const draft = (sourceEventId: string) =>
    withCompany(pool.db, tenant.companyId, (tx) =>
      queueStaffMessage(tx, send, { id: testId(), companyId: tenant.companyId, projectId: tenant.projectId, userAccountId: tenant.officeUserId, sourceEventId, subject: SUBJECT, body: "Lars Mikkelsen, the ticket is now yours." }),
    )
  const queue = async () => {
    const queued = await draft(testId())
    assert.ok(queued !== null, "a new event's notice is queued")
    return queued
  }
  const read = async (id: string) => {
    const [row] = await withCompany(pool.db, tenant.companyId, (tx) => tx.select().from(message).where(eq(message.id, id)))
    return row
  }

  before(async () => {
    pool = createDb(api.url, { max: 4 })
    ownerPool = createDb(owner.url, { max: 1 })
    tenant = await seedConsumerTenant(pool)
    const [lars] = await withCompany(pool.db, tenant.companyId, (tx) => tx.select({ email: userAccount.email }).from(userAccount).where(eq(userAccount.id, tenant.officeUserId)))
    address = lars.email
  })
  after(async () => {
    if (tenant !== undefined) await dropConsumerTenant(pool, ownerPool, tenant.companyId)
    await pool?.close()
    await ownerPool?.close()
  })

  test("is a job of the registry, retried twice", () => {
    const job = JOBS.find((candidate) => candidate.queue === SEND_MESSAGE_QUEUE)
    assert.ok(job !== undefined)
    assert.equal(job.queueOptions?.retryLimit, MAX_ATTEMPTS - 1)
  })

  test("a message is queued to the account's address with its job sent beside it, once for an event", async () => {
    const event = testId()
    const queued = await draft(event)
    assert.ok(queued !== null)
    const row = await read(queued.id)
    assert.deepEqual([row.status, row.channel, row.recipient, row.subject, row.attempts, row.projectId], ["queued", "email", address, SUBJECT, 0, tenant.projectId])
    assert.deepEqual(sent.at(-1), { name: SEND_MESSAGE_QUEUE, data: { companyId: tenant.companyId, messageId: queued.id } })
    const before = sent.length
    assert.equal(await draft(event), null, "the event already told this account")
    assert.equal(sent.length, before, "no second job")
  })

  test("the provider sends it and the log says sent, by whom and when", async () => {
    const queued = await queue()
    const provider = scripted(["ok"])
    assert.equal(await sendMessage({ companyId: tenant.companyId, messageId: queued.id }, context(provider)), "sent")
    assert.deepEqual(provider.handed, [{ id: queued.id, channel: "email", to: address, subject: SUBJECT, body: (await read(queued.id)).body }])
    const row = await read(queued.id)
    assert.deepEqual([row.status, row.attempts, row.provider, row.providerMessageId, row.sentAt?.toISOString(), row.reason], ["sent", 1, "scripted", "scripted-1", NOW.toISOString(), null])
    assert.equal(await sendMessage({ companyId: tenant.companyId, messageId: queued.id }, context(provider)), "settled", "a redelivered job writes nothing")
    assert.equal(provider.handed.length, 1)
  })

  test("a failing provider is tried again until the last attempt marks the message failed", async () => {
    const queued = await queue()
    const data: SendMessageData = { companyId: tenant.companyId, messageId: queued.id }
    const provider = scripted([new Error("Mailbox unavailable"), new Error("Mailbox unavailable"), new Error("Mailbox full")])
    await assert.rejects(sendMessage(data, context(provider)), /Mailbox unavailable/)
    assert.deepEqual([(await read(queued.id)).status, (await read(queued.id)).attempts, (await read(queued.id)).reason], ["queued", 1, "Mailbox unavailable"])
    await assert.rejects(sendMessage(data, context(provider)), /Mailbox unavailable/)
    assert.equal(await sendMessage(data, context(provider)), "failed")
    const row = await read(queued.id)
    assert.deepEqual([row.status, row.attempts, row.reason, row.sentAt], ["failed", MAX_ATTEMPTS, "Mailbox full", null])
  })

  test("the log-only sender is the default: it sends nothing and logs the address masked", async () => {
    const queued = await queue()
    lines.length = 0
    assert.equal(await sendMessage({ companyId: tenant.companyId, messageId: queued.id }, context(messagingProviderFromEnv(undefined, log))), "sent")
    const row = await read(queued.id)
    assert.deepEqual([row.provider, row.providerMessageId], ["log", `log-${queued.id}`])
    assert.deepEqual(lines, [`messaging: log-only sender: email ${queued.id} to l***@${address.split("@")[1]}, not sent`])
    assert.ok(!lines.join("").includes("Lars"), "nothing the message says")
  })
})

describe("the messaging provider switch", () => {
  test("unset or log is the log-only sender; any other name stops the start", () => {
    assert.ok(messagingProviderFromEnv(undefined) instanceof LogOnlyProvider)
    assert.ok(messagingProviderFromEnv("log") instanceof LogOnlyProvider)
    assert.throws(() => messagingProviderFromEnv("sendgrid"), /MESSAGING_PROVIDER=sendgrid names no provider here/)
  })
})
