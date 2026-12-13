// A container moved to another subscription where it stands (#771).
// `POST /containers/:id/subscription-move` moves one container: the placement
// it serves ends on `on` and the same container's placement under the
// subscription the body names begins there, at the same property or shared
// point, with no stock movement, since nothing moved. The bulk move is the
// common case, an agreement replaced or renewed: `POST /subscriptions/:id/
// move-containers` and `POST /agreements/:id/move-containers` move every
// container serving the subscription, or any of the agreement's, on the day
// before `on`, all or none. The statements and the rules are
// `@waste/db/commands/subscription-moves`'; a route finds what its path names
// under the caller's scope (its 404), validates the body, and answers the new
// placements as `GET /placements` reads them.
//
// The grant is `resources.containers`' `create` throughout, as the issue's:
// what a move writes is a placement, wherever it is asked from. Generation
// reads the placement in force on each service date, so a container is a
// candidate under one subscription a day and its stops never double; the
// planned routes from `on` are put right by a run asked as a pause asks one
// (service-ends.ts), best effort, where the caller may ask one.
import { ContainerServicePlacement, SubscriptionMove, SubscriptionMoved } from "@waste/contracts/containers"
import type { Tx } from "@waste/db/client"
import type { JobSender } from "@waste/db/jobs"
import { moveServingContainers, moveToSubscription } from "@waste/db/commands/subscription-moves"
import { subscription } from "@waste/db/schema/agreements"
import { containerServicePlacement } from "@waste/db/schema/containers"
import { and, asc, eq, inArray } from "drizzle-orm"

import { actorOf, type Principal } from "../auth/principal"
import type { RouteDeps } from "../deps"
import { created, describeCreated, describeJson, IdParam, routes } from "../operation"
import { describeProblem } from "../problem"
import { noSuchAgreement, noSuchSubscription, readAgreement, readSubscription } from "./agreements"
import { getContainer } from "./container-writes"
import { getPlacement, placementOf } from "./containers"
import { askRuns, mergedRuns, runsBringingBack, stopsLeft } from "./service-ends"

const MODULE = "resources.containers"

const RULES =
  "The new subscription is the container's project's (400 on `subscriptionId`), another than the one it serves (400), at the same property or shared point (400: a container that changes place is returned and issued again), its product taking the container's type where it names one (400, the issue's rule of #754), and in force on `on` (400 on `on`), which comes after the first day of the placement it ends (400 on `on`). The container is in service (409: not in service), no placement of it begins on or after `on` (409 naming the day), the new subscription's place still serves (409 naming the status), and the subscription has room for it from `on` beside the placements it holds (409, the issue's quantity rule). The placement it serves — its latest to begin before `on` — ends on `on` where it runs past it, and one a termination already ended on or before `on`, whose bin stayed, ends nothing more; the new one begins on `on`, open, with the same fraction and frequency override. No stock movement is written, so the container stays in service in the ledger, and the two placement rows are one change in the container's history. Generation's planned routes from `on` are run again where the caller may ask a run (`edit` on `route-studio.schemes`), best effort: a container serves under one subscription a day, so its stops never double."

/** The containers the new placements belong to, for the runs that put their routes right. */
async function containersOf(tx: Tx, companyId: string, placementIds: readonly string[]): Promise<string[]> {
  if (placementIds.length === 0) return []
  const rows = await tx
    .select({ containerId: containerServicePlacement.containerId })
    .from(containerServicePlacement)
    .where(and(eq(containerServicePlacement.companyId, companyId), inArray(containerServicePlacement.id, [...placementIds])))
    .orderBy(asc(containerServicePlacement.containerId))
  return rows.map((row) => row.containerId)
}

/** The planned routes from `on` at the moved containers, run again: those that stop at them, and those whose schemes served them lately. */
async function rerun(tx: Tx, principal: Principal, jobs: JobSender, projectId: string, placementIds: readonly string[], on: string, now: () => Date): Promise<void> {
  const within = { companyId: principal.companyId, projectId }
  const containerIds = await containersOf(tx, principal.companyId, placementIds)
  const window = { from: on, to: null }
  const { runs } = await stopsLeft(tx, within, containerIds, window)
  await askRuns(tx, principal, jobs, within, mergedRuns(runs, await runsBringingBack(tx, within, containerIds, window)), now)
}

async function answered(tx: Tx, principal: Principal, placementIds: readonly string[]): Promise<SubscriptionMoved> {
  const placements: ContainerServicePlacement[] = []
  for (const id of placementIds) placements.push(placementOf(await getPlacement(tx, principal, id)))
  return { placements }
}

const bulkProblems = {
  409: describeProblem("No container serves it on the day before `on`, or one of them is refused as its own move would be — not in service, placed again from a later day, the new subscription's place not served, or its quantity full — naming the container; none is moved."),
}

export function subscriptionMoveRoutes(deps: RouteDeps) {
  const { now, jobs } = deps
  return routes(deps)
    .post(
      "/containers/:id/subscription-move",
      {
        operationId: "moveContainerToSubscription",
        summary: "Move a container to another subscription where it stands",
        description: `Moves the container the path names to the subscription the body names from \`on\` (#771): it stays at the same property or shared point and in service, and the placement it serves ends on \`on\` while its placement under the new subscription begins there. ${RULES} Answers the new placement, with its \`Location\`.`,
        module: MODULE,
        action: "create",
        params: IdParam,
        body: SubscriptionMove,
        invalid: ["the body names a member it does not own, names a subscription outside the container's project, the one it serves or one at another place, one whose product takes another container type, or puts `on` outside the new subscription's period or on or before the first day of the placement it ends"],
        responses: {
          201: describeCreated("The container's placement under the new subscription, from `on`.", ContainerServicePlacement),
          404: describeProblem("No container with that id in the projects this account works in."),
          409: describeProblem("The container is not in service, is placed again from a later day, the new subscription's place no longer serves, or the subscription's quantity is full from `on`."),
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const subject = await getContainer(tx, principal, id)
        const placementId = await moveToSubscription(tx, actorOf(principal), { id: subject.id, projectId: subject.projectId, label: subject.label }, body)
        await rerun(tx, principal, jobs, subject.projectId, [placementId], body.on, now)
        return created(c, "/placements", placementOf(await getPlacement(tx, principal, placementId)))
      },
    )
    .post(
      "/subscriptions/:id/move-containers",
      {
        operationId: "moveSubscriptionContainers",
        summary: "Move a subscription's containers to another subscription",
        description: `Moves every container serving the subscription the path names on the day before \`on\` — its placement beginning before \`on\` and in force on the day before, ended on \`on\` by a termination or not — to the subscription the body names, as \`POST /containers/{id}/subscription-move\` moves one, all or none (#771): the bulk move of an agreement replaced or renewed. The containers are locked in id order and moved one by one in one transaction, so the quantity counts each one moved before the next, and a refusal of any, naming its container, moves none; a container already moved there from \`on\` is left as it stands. ${RULES} Answers the new placements in the containers' id order.`,
        module: MODULE,
        action: "create",
        params: IdParam,
        body: SubscriptionMove,
        invalid: ["the body is malformed, or one container's move names a subscription outside the project, the one it serves or one at another place, one whose product takes another type, or a day outside its period or on or before a placement's first day"],
        responses: {
          200: describeJson("The containers' placements under the new subscription, from `on`.", SubscriptionMoved),
          404: describeProblem("No subscription with that id in the projects this account works in."),
          ...bulkProblems,
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const from = await readSubscription(tx, principal, id)
        if (from === undefined) throw noSuchSubscription(id)
        const placementIds = await moveServingContainers(tx, actorOf(principal), { projectId: from.projectId, subscriptionIds: [from.id] }, body)
        await rerun(tx, principal, jobs, from.projectId, placementIds, body.on, now)
        return c.json(await answered(tx, principal, placementIds))
      },
    )
    .post(
      "/agreements/:id/move-containers",
      {
        operationId: "moveAgreementContainers",
        summary: "Move an agreement's containers to another subscription",
        description: `Moves every container serving any of the agreement's subscriptions on the day before \`on\` to the subscription the body names, as \`POST /subscriptions/{id}/move-containers\` does for one subscription, all or none (#771): the agreement replaced or renewed, its containers going on under the new agreement's subscription with nothing moved. A container at another place than the new subscription's is refused, naming it, and none is moved. ${RULES} Answers the new placements in the containers' id order.`,
        module: MODULE,
        action: "create",
        params: IdParam,
        body: SubscriptionMove,
        invalid: ["the body is malformed, or one container's move names a subscription outside the project, the one it serves or one at another place, one whose product takes another type, or a day outside its period or on or before a placement's first day"],
        responses: {
          200: describeJson("The containers' placements under the new subscription, from `on`.", SubscriptionMoved),
          404: describeProblem("No agreement with that id in the projects this account works in."),
          ...bulkProblems,
        },
      },
      async (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const tx = c.get("tx")
        const principal = c.get("principal")
        const from = await readAgreement(tx, principal, id)
        if (from === undefined) throw noSuchAgreement(id)
        const held = await tx
          .select({ id: subscription.id })
          .from(subscription)
          .where(and(eq(subscription.companyId, principal.companyId), eq(subscription.agreementId, from.id)))
          .orderBy(asc(subscription.id))
        const placementIds = await moveServingContainers(tx, actorOf(principal), { projectId: from.projectId, subscriptionIds: held.map((row) => row.id) }, body)
        await rerun(tx, principal, jobs, from.projectId, placementIds, body.on, now)
        return c.json(await answered(tx, principal, placementIds))
      },
    )
}
