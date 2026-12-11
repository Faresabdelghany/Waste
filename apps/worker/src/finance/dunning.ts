// The dunning sweep (#291 C17): every hour, each project with a payment
// reminder policy, once its clock is at or past `DUNNING_HOUR`, reminds its
// overdue invoices of their next step — read by `overdueInvoices`
// (@waste/db/commands/dunning) in id order, a page at a time — and charges
// the step's fee, within the legal cap, as a `reminder-fee` Billable Event the
// payer's next billing run invoices.
//
// Each invoice is its own fenced transaction (`remindInvoice`), under the
// lock of the run that issued it, so a payment registered meanwhile is read
// before the reminder is judged, and one invoice's failure keeps the others'
// reminders. A reminder is sent once: the reminder's (invoice, step) is
// unique, the message is keyed by the reminder's id, and the fee by the
// reminder, so a run that overlaps another, or the day's later runs, send
// nothing twice. An invoice whose message the queue refuses — no address, an
// inactive template — writes nothing and is logged; the next run tries again.
//
// Bounded: at most `DUNNING_BATCH` invoices a project a run, the rest read by
// the next hour's run. The projects are read across companies as
// `wms_worker`; everything else runs as `wms_api` under `withCompany`.
import { overdueInvoices, readDunningPolicy, remindInvoice } from "@waste/db/commands/dunning"
import { newId } from "@waste/db/ids"
import { projectCurrency } from "@waste/db/query/project-clock"
import { withCompany } from "@waste/db/tenant"
import { dayInTimezone, wallClockIn } from "@waste/domain/clock"
import { DUNNING_HOUR } from "@waste/domain/finance/dunning"
import { sql } from "drizzle-orm"

import { defineJob, type JobContext } from "../runtime/definition"

export const DUNNING_QUEUE = "finance.dunning"

/** The invoices one page reads. */
export const DUNNING_PAGE = 50
/** The invoices one run reminds at most a project; the next hour's run reads the rest. */
export const DUNNING_BATCH = 500

export type DunningData = { source: "schedule" | "manual" }

/** A project with a policy, and its clock now. */
export type DunningProject = { companyId: string; projectId: string; today: string; hour: number }

export async function dunningProjects(worker: JobContext["worker"], at: Date): Promise<DunningProject[]> {
  const rows = await worker.db.execute<{ company_id: string; project_id: string; timezone: string }>(sql`
    select d.company_id, d.project_id, p.timezone
      from wms.dunning_policy d
      join wms.project p on p.company_id = d.company_id and p.id = d.project_id
     where exists (select 1 from wms.dunning_step s where s.company_id = d.company_id and s.policy_id = d.id)
     order by d.company_id, d.project_id
  `)
  return rows.map((row) => ({ companyId: row.company_id, projectId: row.project_id, today: dayInTimezone(at, row.timezone), hour: wallClockIn(at, row.timezone).hour }))
}

export type ProjectDunned = { companyId: string; projectId: string; today: string; reminded: number; fees: number; refused: number }

/** One project's overdue invoices reminded on `today`, at most `batch`. */
export async function dunProject(project: Pick<DunningProject, "companyId" | "projectId" | "today">, { api, send, log }: Pick<JobContext, "api" | "send" | "log">, batch = DUNNING_BATCH): Promise<ProjectDunned> {
  const scope = { companyId: project.companyId, projectId: project.projectId }
  const outcome: ProjectDunned = { ...scope, today: project.today, reminded: 0, fees: 0, refused: 0 }
  const setting = await withCompany(api.db, scope.companyId, async (tx) => ({ policy: await readDunningPolicy(tx, scope), currency: await projectCurrency(tx, scope.companyId, scope.projectId) }))
  if (setting.policy === null) return outcome
  const policy = setting.policy
  let after: string | null = null
  for (let read = 0; read < batch; ) {
    const ids = await withCompany(api.db, scope.companyId, (tx) => overdueInvoices(tx, scope, project.today, after, Math.min(DUNNING_PAGE, batch - read)))
    if (ids.length === 0) break
    for (const invoiceId of ids) {
      const result = await withCompany(api.db, scope.companyId, (tx) => remindInvoice(tx, send, { scope, invoiceId, today: project.today, policy, policyCurrency: setting.currency, newId }))
      if (result.kind === "reminded") {
        outcome.reminded += 1
        if (result.feeEventId !== null) outcome.fees += 1
      } else if (result.kind === "refused") {
        outcome.refused += 1
        log(`dunning: project ${scope.projectId}, invoice ${invoiceId} not reminded on ${project.today}: ${result.refusal.sentence}`)
      }
    }
    read += ids.length
    after = ids[ids.length - 1] ?? null
  }
  if (outcome.reminded > 0) log(`dunning: project ${scope.projectId} → ${outcome.reminded} reminded on ${project.today}, ${outcome.fees} with a fee`)
  return outcome
}

export async function runDunning(context: Pick<JobContext, "api" | "worker" | "send" | "log" | "now">): Promise<ProjectDunned[]> {
  const outcomes: ProjectDunned[] = []
  for (const project of await dunningProjects(context.worker, context.now())) {
    if (project.hour < DUNNING_HOUR) continue
    outcomes.push(await dunProject(project, context))
  }
  return outcomes
}

export const dunningJob = defineJob<DunningData>({
  queue: DUNNING_QUEUE,
  description: `Reminds each project's overdue invoices of the next step of its payment reminder policy, once the project's clock passes ${DUNNING_HOUR} in the morning, and charges the step's fee within the legal cap as a reminder-fee Billable Event; at most ${DUNNING_BATCH} invoices a project a run, each step of an invoice once (#291 C17).`,
  handler: async (_jobs, context) => {
    await runDunning(context)
  },
  // Hourly, at twenty-three past, off the hour every other schedule meets on.
  schedule: "23 * * * *",
  scheduleData: { source: "schedule" },
  scheduleOptions: { tz: "UTC", missed: "skip" },
  // No retry: the next hour is the retry, reading the same.
  queueOptions: { retryLimit: 0, deleteAfterSeconds: 86_400 },
})
