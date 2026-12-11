// The proofs' purge (O1 of #290): a driver's photo or signature older than
// the retention days leaves Storage, unless an open ticket names its stop —
// or, for a proof of the route itself, its route — so a dispute still being
// worked keeps its evidence, and the night after the ticket closes removes
// it. A Field Inspection's photo, in the same private `proofs` bucket under
// the inspection's own prefix (M23 of #293), follows the same days (#523),
// unless its inspection is still open: the office still works it, as a ticket
// is worked, and the night after it closes removes what is past the days.
// Nightly, across companies as the worker role, over every object older
// than the days: a missed night, a retention lowered or the key set late is
// caught up by the next, and a key removed before is asked again and counts
// nothing, Storage answering only what it held. That is one call per hundred
// expired keys a night, a handful at the Pilot's volume; a record of what was
// purged is the step when it is not. The rows stay — `proof_of_service` and
// `field_inspection_photo` are ledgers, which the worker's role may not
// delete from — and the office's reads of them say the object is gone (a
// null URL, `GET /pickups/:id/proof-objects` and
// `GET /field-inspections/:id/photo-objects`). The days and Storage's key are
// the deployment's settings (`PROOF_RETENTION_DAYS`,
// `SUPABASE_SERVICE_ROLE_KEY`, apps/pilot/README.md), never code defaults:
// without either, the job removes nothing and says so.
import type { ProofStorage } from "@waste/db/storage"
import type { FieldInspectionStatus } from "@waste/domain/inspections/vocabulary"
import { OPEN_TICKET_STATUSES } from "@waste/domain/resolution/vocabulary"
import { sql } from "drizzle-orm"

import { defineJob, type JobContext } from "../runtime/definition"

export const PURGE_PROOF_OBJECTS_QUEUE = "execution.purge-proof-objects"
/** 03:45 UTC every day: after Plan Ahead and the routing sweep, the quiet hour. */
export const PURGE_PROOF_OBJECTS_SCHEDULE = "45 3 * * *"
/** Keys removed per call to Storage. */
export const PURGE_BATCH = 100

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * What the purge adds to the core: the proofs' Storage (O1 of #290), where
 * the deployment holds Supabase's URL and service-role key, and the days a
 * photo or a signature, and an inspection's photo, is kept
 * (`PROOF_RETENTION_DAYS`) — each undefined where the deployment sets none,
 * and then the purge removes nothing. main.ts builds them; a test hands in a
 * fake.
 */
export type ProofRetention = { proofStorage: ProofStorage | undefined; proofRetentionDays: number | undefined }

export type PurgeProofObjectsData = {
  source: "schedule" | "manual"
}

export type ExpiredObject = { companyId: string; objectKey: string }

/**
 * The photos and signatures recorded more than `days` ago whose stop — or,
 * for a proof of the route itself, whose route — no open ticket names:
 * across companies, as the worker role, oldest first. It reads and writes
 * nothing else.
 */
export async function expiredProofObjects(worker: JobContext["worker"], at: Date, days: number): Promise<ExpiredObject[]> {
  const before = new Date(at.getTime() - days * DAY_MS).toISOString()
  const open = sql.join(
    OPEN_TICKET_STATUSES.map((status) => sql`${status}`),
    sql`, `,
  )
  const rows = await worker.db.execute<{ company_id: string; object_key: string }>(sql`
    select p.company_id, p.object_key
      from wms.proof_of_service p
     where p.object_key is not null
       and p.kind in ('photo', 'signature')
       and p.occurred_at < ${before}::timestamptz
       and not exists (
         select 1 from wms.ticket t
          where t.company_id = p.company_id
            and t.route_id = p.route_id
            and (p.pickup_id is null or t.pickup_id = p.pickup_id)
            and t.status in (${open})
       )
     order by p.occurred_at, p.id
  `)
  return rows.map((row) => ({ companyId: row.company_id, objectKey: row.object_key }))
}

/** The status in which an inspection is still the office's to work, and holds its photos. */
const OPEN_INSPECTION: FieldInspectionStatus = "open"

/**
 * The Field Inspections' photos appended more than `days` ago whose
 * inspection is closed: across companies, as the worker role, oldest first.
 * A photo's age is when it was appended, as a proof's is when it was
 * recorded. It reads and writes nothing else.
 */
export async function expiredInspectionPhotos(worker: JobContext["worker"], at: Date, days: number): Promise<ExpiredObject[]> {
  const before = new Date(at.getTime() - days * DAY_MS).toISOString()
  const rows = await worker.db.execute<{ company_id: string; object_key: string }>(sql`
    select p.company_id, p.object_key
      from wms.field_inspection_photo p
      join wms.field_inspection i
        on i.company_id = p.company_id
       and i.id = p.inspection_id
     where p.recorded_at < ${before}::timestamptz
       and i.status <> ${OPEN_INSPECTION}
     order by p.recorded_at, p.id
  `)
  return rows.map((row) => ({ companyId: row.company_id, objectKey: row.object_key }))
}

/** What a night removed, of each kind: Storage counts only what it held. */
export type PurgeOutcome = { removed: { proofs: number; inspectionPhotos: number } } | { skipped: "no-storage" | "no-retention" }

/** Removes the keys from Storage, a batch to a call, and answers how many it held. */
async function removeAll(storage: ProofStorage, expired: readonly ExpiredObject[]): Promise<number> {
  let removed = 0
  for (let start = 0; start < expired.length; start += PURGE_BATCH) {
    removed += await storage.remove(expired.slice(start, start + PURGE_BATCH).map((object) => object.objectKey))
  }
  return removed
}

export async function purgeProofObjects(context: Pick<JobContext, "worker" | "now" | "log"> & ProofRetention): Promise<PurgeOutcome> {
  const storage = context.proofStorage
  if (storage === undefined) {
    context.log("proofs: no Storage key on this deployment; no photo or signature is purged, nor an inspection's photo")
    return { skipped: "no-storage" }
  }
  const days = context.proofRetentionDays
  if (days === undefined) {
    context.log("proofs: PROOF_RETENTION_DAYS is unset; no photo or signature is purged, nor an inspection's photo")
    return { skipped: "no-retention" }
  }
  const at = context.now()
  const proofs = await expiredProofObjects(context.worker, at, days)
  const inspectionPhotos = await expiredInspectionPhotos(context.worker, at, days)
  // Storage is called outside any transaction (#124 §4): the reads above have ended.
  const removed = { proofs: await removeAll(storage, proofs), inspectionPhotos: await removeAll(storage, inspectionPhotos) }
  context.log(`proofs: removed ${removed.proofs} photos and signatures older than ${days} days, of ${proofs.length} past them`)
  context.log(`inspections: removed ${removed.inspectionPhotos} photos older than ${days} days, of ${inspectionPhotos.length} past them`)
  return { removed }
}

export const purgeProofObjectsJob = defineJob<PurgeProofObjectsData, JobContext & ProofRetention>({
  queue: PURGE_PROOF_OBJECTS_QUEUE,
  description:
    "Removes from Storage the photos and signatures older than the retention days whose stop no open ticket names (O1 of #290), and the closed Field Inspections' photos older than the same days (#523).",
  handler: async (_jobs, context) => await purgeProofObjects(context),
  schedule: PURGE_PROOF_OBJECTS_SCHEDULE,
  scheduleData: { source: "schedule" },
  scheduleOptions: { tz: "UTC", missed: "once" },
  // No retry: the next night is the retry, asking again for every key past the days.
  queueOptions: { retryLimit: 0, deleteAfterSeconds: 604_800 },
})
