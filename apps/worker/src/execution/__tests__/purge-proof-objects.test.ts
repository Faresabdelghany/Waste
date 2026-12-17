// The proofs' purge (O1 of #290) over a fake Storage: every photo or
// signature older than the retention days is removed, however long ago it
// crossed them, unless an open ticket names its stop — or, for a proof of
// the route itself, its route; a younger one and any other proof kind stay;
// a Field Inspection's photo past the same days is removed once its
// inspection is closed, and an open one holds it until the night after it
// closes (#523); every row stays; a night run again removes nothing new; and
// without Storage or the days, nothing is removed and the log says why. The sweep reads across companies
// as the worker role, so the suite runs on a database of its own.
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"

import { createDb, type Database } from "@waste/db/client"
import { openTicket } from "@waste/db/commands/open-ticket"
import { migrateDatabase } from "@waste/db/migrate"
import { proofOfService } from "@waste/db/schema/execution"
import { fieldInspection, fieldInspectionPhoto } from "@waste/db/schema/inspections"
import type { ProofStorage } from "@waste/db/storage"
import { withCompany } from "@waste/db/tenant"
import { inspectionPhotoKeyOf, objectKeyOf } from "@waste/domain/storage-objects"
import { and, eq } from "drizzle-orm"

import type { WorkerContext } from "../../jobs"
import { expiredInspectionPhotos, expiredProofObjects, purgeProofObjects } from "../purge-proof-objects"
import { seedConsumerTenant, seedRoute, testId, type ConsumerTenant, type SeededRoute } from "../../__tests__/consumer-fixtures"
import { jobContext } from "../../__tests__/context"
import { createTestDatabase, rolesUnderTest, testDatabaseName, withDatabaseName } from "../../__tests__/database"

const roles = rolesUnderTest()

const NOW = new Date("2031-01-15T03:45:00.000Z")
const RETENTION_DAYS = 90
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000)

describe("execution.purge-proof-objects", { skip: roles.skip }, () => {
  const name = testDatabaseName("purge")
  let admin: Database
  let api: Database
  let worker: Database
  let tenant: ConsumerTenant
  let disputedRoute: SeededRoute
  let quietRoute: SeededRoute
  /** What the fake Storage holds: every key a proof names, until the purge removes it. */
  const held = new Set<string>()
  const removed: string[] = []
  const lines: string[] = []
  const storage: ProofStorage = {
    signUpload: async () => {
      throw new Error("not the purge's")
    },
    signReads: async () => {
      throw new Error("not the purge's")
    },
    remove: async (keys) => {
      const there = keys.filter((key) => held.delete(key))
      removed.push(...there)
      return there.length
    },
  }
  const context = (overrides: Partial<WorkerContext> = {}) => jobContext({ api, worker, now: () => NOW, log: (line) => void lines.push(line), proofStorage: storage, proofRetentionDays: RETENTION_DAYS, ...overrides })

  /** A proof with an object, of a stop or of the route itself, recorded by the office `days` ago; answers its key. */
  const proof = async (route: SeededRoute, pickupId: string | null, kind: "photo" | "signature", days: number): Promise<string> => {
    const id = testId()
    const objectKey = objectKeyOf({ companyId: tenant.companyId, routeId: route.id, commandId: id }, kind === "photo" ? "jpg" : "png")
    await withCompany(api.db, tenant.companyId, (tx) =>
      tx.insert(proofOfService).values({ id, companyId: tenant.companyId, projectId: tenant.projectId, routeId: route.id, pickupId, kind, source: "dispatch", occurredAt: daysAgo(days), recordedBy: tenant.officeUserId, objectKey }),
    )
    held.add(objectKey)
    return objectKey
  }

  /** A Field Inspection of the tenant's first container, open or closed `days` ago; answers its id. */
  const inspection = async (status: "open" | "closed", days: number): Promise<string> => {
    const id = testId()
    await withCompany(api.db, tenant.companyId, (tx) =>
      tx.insert(fieldInspection).values({
        id,
        companyId: tenant.companyId,
        projectId: tenant.projectId,
        containerId: tenant.containers.bin1.id,
        inspectorId: tenant.officeUserId,
        inspectedAt: daysAgo(days),
        outcome: "compliant",
        status,
        closedAt: status === "closed" ? daysAgo(days) : null,
      }),
    )
    return id
  }

  /** A photo appended to an inspection `days` ago, its object in Storage; answers its key. */
  const inspectionPhoto = async (inspectionId: string, days: number): Promise<string> => {
    const photoId = testId()
    const objectKey = inspectionPhotoKeyOf({ companyId: tenant.companyId, inspectionId, photoId }, "jpg")
    await withCompany(api.db, tenant.companyId, (tx) =>
      tx.insert(fieldInspectionPhoto).values({ id: photoId, companyId: tenant.companyId, projectId: tenant.projectId, inspectionId, objectKey, recordedBy: tenant.officeUserId, recordedAt: daysAgo(days) }),
    )
    held.add(objectKey)
    return objectKey
  }

  let expired: string
  let disputed: string
  let young: string
  let longGone: string
  let routeDisputed: string
  let routeQuiet: string
  let openInspection: string
  let inspectionExpired: string
  let inspectionYoung: string
  let inspectionLongGone: string
  let inspectionHeld: string

  before(async () => {
    admin = createDb(roles.adminUrl, { max: 1 })
    await createTestDatabase(admin, name)
    await migrateDatabase(withDatabaseName(roles.adminUrl, name))
    api = createDb(withDatabaseName(roles.apiUrl, name), { max: 2 })
    worker = createDb(withDatabaseName(roles.workerUrl, name), { max: 2 })
    tenant = await seedConsumerTenant(api)
    disputedRoute = await seedRoute(api, tenant, { pickups: [{ container: "bin1", status: "planned" }, { container: "bin2", status: "planned" }] })
    quietRoute = await seedRoute(api, tenant, { pickups: [{ container: "bin1", status: "planned" }] })
    const [first, second] = disputedRoute.pickupIds
    expired = await proof(disputedRoute, first, "photo", RETENTION_DAYS + 1)
    disputed = await proof(disputedRoute, second, "signature", RETENTION_DAYS + 2)
    young = await proof(disputedRoute, first, "photo", RETENTION_DAYS - 1)
    // Long past the days — a night missed, the key set late, the days lowered — and removed all the same.
    longGone = await proof(disputedRoute, first, "photo", RETENTION_DAYS + 30)
    // A photo of the route itself: its route's open ticket keeps it, and on a route with none it goes.
    routeDisputed = await proof(disputedRoute, null, "photo", RETENTION_DAYS + 5)
    routeQuiet = await proof(quietRoute, null, "photo", RETENTION_DAYS + 5)
    // A closed inspection's photos go once past the days, a younger one stays.
    const closed = await inspection("closed", RETENTION_DAYS + 40)
    inspectionExpired = await inspectionPhoto(closed, RETENTION_DAYS + 1)
    inspectionYoung = await inspectionPhoto(closed, RETENTION_DAYS - 1)
    inspectionLongGone = await inspectionPhoto(closed, RETENTION_DAYS + 30)
    // An open inspection is still the office's to work: its photo stays, however old.
    openInspection = await inspection("open", RETENTION_DAYS + 40)
    inspectionHeld = await inspectionPhoto(openInspection, RETENTION_DAYS + 20)
    // A stop under an open ticket keeps its evidence.
    await withCompany(api.db, tenant.companyId, (tx) =>
      openTicket(tx, {
        companyId: tenant.companyId,
        draft: {
          projectId: tenant.projectId,
          kind: "complaint",
          priority: "medium",
          source: "phone",
          subject: "Disputed collection",
          description: "The customer disputes the signature",
          occurredAt: daysAgo(RETENTION_DAYS + 2),
          dueAt: null,
          assigneeUserAccountId: null,
          links: { routeId: disputedRoute.id, pickupId: second, containerId: null, propertyId: null, sharedCollectionPointId: null, customerId: null, agreementId: null, driverId: null, parentTicketId: null },
          alertId: null,
        },
        createdBy: tenant.officeUserId,
        sourceEventId: null,
        newId: testId,
        now: () => daysAgo(RETENTION_DAYS + 2),
        automation: { send: async () => null, by: null },
      }),
    )
  })
  after(async () => {
    await Promise.allSettled([api?.close(), worker?.close()])
    try {
      await admin?.sql.unsafe(`drop database if exists "${name}" with (force)`)
    } finally {
      await admin?.close()
    }
  })

  test("finds every photo and signature past the days, oldest first, whose stop — or route, for the route's own — no open ticket names", async () => {
    const found = await expiredProofObjects(worker, NOW, RETENTION_DAYS)
    assert.deepEqual(
      found.map((object) => object.objectKey),
      [longGone, routeQuiet, expired],
    )
    assert.ok(found.every((object) => object.companyId === tenant.companyId))
    for (const kept of [disputed, young, routeDisputed]) assert.ok(!found.some((object) => object.objectKey === kept), kept)
  })

  test("finds every inspection photo past the days, oldest first, whose inspection is closed", async () => {
    const found = await expiredInspectionPhotos(worker, NOW, RETENTION_DAYS)
    assert.deepEqual(
      found.map((object) => object.objectKey),
      [inspectionLongGone, inspectionExpired],
    )
    assert.ok(found.every((object) => object.companyId === tenant.companyId))
    for (const kept of [inspectionYoung, inspectionHeld]) assert.ok(!found.some((object) => object.objectKey === kept), kept)
  })

  test("removes them from Storage and counts what Storage held; the proof and inspection photo rows stay, and a night run again removes nothing new", async () => {
    assert.deepEqual(await purgeProofObjects(context()), { removed: { proofs: 3, inspectionPhotos: 2 } })
    assert.deepEqual(removed, [longGone, routeQuiet, expired, inspectionLongGone, inspectionExpired])
    assert.deepEqual(lines.slice(-2), ["proofs: removed 3 photos and signatures older than 90 days, of 3 past them", "inspections: removed 2 photos older than 90 days, of 2 past them"])
    const rows = await withCompany(api.db, tenant.companyId, (tx) => tx.select({ id: proofOfService.id }).from(proofOfService))
    assert.equal(rows.length, 6, "the ledger keeps every row")
    const photos = await withCompany(api.db, tenant.companyId, (tx) => tx.select({ objectKey: fieldInspectionPhoto.objectKey }).from(fieldInspectionPhoto))
    assert.equal(photos.length, 4, "the inspections' ledger keeps every row, a purged photo's key with it")
    for (const gone of [inspectionLongGone, inspectionExpired]) assert.ok(photos.some((photo) => photo.objectKey === gone), gone)
    for (const kept of [inspectionYoung, inspectionHeld]) assert.ok(held.has(kept), kept)

    assert.deepEqual(await purgeProofObjects(context()), { removed: { proofs: 0, inspectionPhotos: 0 } })
    assert.deepEqual(lines.slice(-2), ["proofs: removed 0 photos and signatures older than 90 days, of 3 past them", "inspections: removed 0 photos older than 90 days, of 2 past them"])
  })

  test("an open inspection holds its photos, and the night after it closes removes those past the days", async () => {
    removed.length = 0
    await withCompany(api.db, tenant.companyId, (tx) =>
      tx
        .update(fieldInspection)
        .set({ status: "closed", closedAt: NOW })
        .where(and(eq(fieldInspection.companyId, tenant.companyId), eq(fieldInspection.id, openInspection))),
    )
    assert.deepEqual(await purgeProofObjects(context()), { removed: { proofs: 0, inspectionPhotos: 1 } })
    assert.deepEqual(removed, [inspectionHeld])
    assert.ok(held.has(inspectionYoung), "a photo younger than the days stays")
  })

  test("without Storage or the days it removes nothing, and says why", async () => {
    removed.length = 0
    assert.deepEqual(await purgeProofObjects(context({ proofStorage: undefined })), { skipped: "no-storage" })
    assert.deepEqual(await purgeProofObjects(context({ proofRetentionDays: undefined })), { skipped: "no-retention" })
    assert.deepEqual(removed, [])
    assert.match(lines.at(-2) ?? "", /no Storage key.*nor an inspection's photo/)
    assert.match(lines.at(-1) ?? "", /PROOF_RETENTION_DAYS is unset.*nor an inspection's photo/)
  })
})
