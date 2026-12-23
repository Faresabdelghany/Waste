// Route Studio › Weighbridge on the API (O27 of #290): the tickets a station's
// weighbridge sent, `weighbridge-ticket-<uuid>` from the start
// (`@waste/contracts/weighbridge`, routes apps/api/src/routes/weighbridge.ts).
// A ticket is the weighbridge's, never the office's: no create and no patch.
// An unmatched one is matched by hand — to a route that ran and a fraction the
// station takes, the ticket then written as the route's Unload, which Weight
// Control reads again (`touches`) — or dismissed with why. The queue opens on
// what waits for the office, the whole of it, beside the window of the routes
// for the rest.
import type { WeighbridgeTicket } from "@waste/contracts/weighbridge"
import { fractionNamed } from "@waste/domain/execution/weighbridge"
import { wasteCodePrinted } from "@waste/domain/registry/waste-code"

import { ORGANISATION_MODULE } from "@/lib/data/containers"
import { MASTER_DATA_KIND_DETAILS, masterDataKindOf } from "@/lib/data/master-data-kinds"
import { STATION_PROJECTS_KEY } from "@/lib/data/place-pickers"
import { WEIGHTS_MODULE } from "@/lib/data/provider-money"
import { TICKET_STATUS_LABELS, UNMATCHED_LABELS, WEIGHBRIDGE_MODULE, WEIGHBRIDGE_PREFIX, WEIGHBRIDGE_RECORD_KIND } from "@/lib/data/weighbridge"

import { command, get, listAll, type ApiFile } from "../client"
import { said, type MappingContext, type ResourceAdapter, type ServerModule } from "./adapter"
import { typed, webIdOf } from "@/lib/records/fields"
import { kilograms } from "@/lib/format/measures"
import { shownOn } from "@/lib/format/clock"
import { referenced, refusal } from "./places"
import { nameVia, referencedServerId } from "./references"
import { routesWindowFrom } from "./routes"
import { moduleAt, moduleKeyOf } from "@/lib/modules/keys"

export type { ApiFile }

const MASTER_KEY = moduleKeyOf(moduleAt("configure.master").workspaceId, moduleAt("configure.master").moduleId)
const ORGANISATION_KEY = moduleKeyOf(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId)

/** The fraction a ticket names, by the name the master data gives it — matched by key, else by its one fraction under the waste code — else the key as the weighbridge sent it. */
function fractionOf(ticket: WeighbridgeTicket, context: MappingContext): string | null {
  const fractions = context.resolve.filter(MASTER_KEY, (record) => masterDataKindOf(record) === "waste-fraction")
  const candidates = fractions.map((record) => ({ id: record.id, key: typed(record, "key") ?? "", wasteCode: typed(record, "wasteCode") || null }))
  const named = fractionNamed(ticket, candidates)
  return (named === null ? undefined : fractions.find((record) => record.id === named)?.name) ?? ticket.fractionKey
}

/**
 * The clock a ticket of no project is read on: its station's projects' — every
 * project's where the station names none — so a ticket waiting for the office
 * never reads on the browser's clock. Where those projects keep different
 * clocks the first is taken, and `named` says so, for the time to carry it.
 */
function stationTimezone(ticket: WeighbridgeTicket, context: MappingContext): { timezone: string | undefined; named: boolean } {
  const served = (context.resolve.byServerId(ticket.unloadingStationId, "station")?.submittedValues?.[STATION_PROJECTS_KEY] ?? "") as string
  const ids = served.split(",").filter((id) => id !== "")
  const projects = context.resolve.filter(ORGANISATION_KEY, (record) => record.recordKind === "Project" && (ids.length === 0 || ids.includes(record.id)))
  const zones = [...new Set(projects.map((project) => typed(project, "timezone")).filter((zone): zone is string => zone !== undefined && zone !== ""))]
  return { timezone: zones[0], named: zones.length > 1 }
}

export const MATCH_TICKET = "match"
export const DISMISS_TICKET = "dismiss"

export const ticketCommandsOffered = (record: { submittedValues?: Record<string, unknown> }): string[] => (record.submittedValues?.status === "unmatched" ? [MATCH_TICKET, DISMISS_TICKET] : [])

export const weighbridgeTicketAdapter: ResourceAdapter<WeighbridgeTicket> = {
  prefix: WEIGHBRIDGE_PREFIX,
  auditTable: "weighbridge_ticket",
  owns: (record) => record.id.startsWith(`${WEIGHBRIDGE_PREFIX}-`),
  // A ticket's status moves by its commands alone.
  statuses: undefined,
  // The office's queue whole, whatever its age; the rest over the routes' window.
  list: async (client) => {
    const [queue, recent] = await Promise.all([
      listAll<WeighbridgeTicket>(client, "/weighbridge-tickets", { status: "unmatched" }),
      listAll<WeighbridgeTicket>(client, "/weighbridge-tickets"),
    ])
    const since = Date.parse(`${routesWindowFrom()}T00:00:00.000Z`)
    const queued = new Set(queue.map((ticket) => ticket.id))
    return [...queue, ...recent.filter((ticket) => !queued.has(ticket.id) && Date.parse(ticket.weighedAt) >= since)]
  },
  read: (client, serverId) => get<WeighbridgeTicket>(client, `/weighbridge-tickets/${serverId}`),
  toRecord: (ticket, context) => {
    const project = ticket.projectId === null ? undefined : referenced(context, "project", ticket.projectId)
    const projectRecord = ticket.projectId === null ? undefined : context.resolve.byServerId(ticket.projectId)
    const projectTimezone = projectRecord === undefined ? undefined : typed(projectRecord, "timezone")
    const fallback = projectTimezone === undefined ? stationTimezone(ticket, context) : { timezone: projectTimezone, named: false }
    const weighed = shownOn(ticket.weighedAt, fallback.timezone)
    const station = nameVia(context, "station", ticket.unloadingStationId)
    const route = ticket.routeId === null ? undefined : nameVia(context, "route", ticket.routeId)
    const fraction = fractionOf(ticket, context)
    return {
      name: `${ticket.ticketNumber} · ${ticket.vehicleRegistration}`,
      context: `${station} · ${route ?? "No route"}`,
      status: TICKET_STATUS_LABELS[ticket.status],
      value: kilograms(ticket.netKg),
      description:
        ticket.status === "unmatched" && ticket.unmatchedReason !== null
          ? `Waiting for the office: ${UNMATCHED_LABELS[ticket.unmatchedReason].toLowerCase()}.`
          : ticket.status === "dismissed"
            ? `Dismissed: ${ticket.dismissedNote ?? ""}`
            : `Written as ${route ?? "its route"}'s unload.`,
      facts: {
        Station: station,
        Ticket: ticket.ticketNumber,
        Plate: ticket.vehicleRegistration,
        ...(ticket.vehicleId === null ? {} : { Vehicle: nameVia(context, "vehicle", ticket.vehicleId) }),
        Weighed: fallback.named && fallback.timezone !== undefined ? `${weighed} (${fallback.timezone})` : weighed,
        ...(ticket.grossKg === null ? {} : { Gross: kilograms(ticket.grossKg) }),
        ...(ticket.tareKg === null ? {} : { Tare: kilograms(ticket.tareKg) }),
        Net: kilograms(ticket.netKg),
        ...(fraction === null ? {} : { "Waste fraction": fraction }),
        ...(ticket.wasteCode === null ? {} : { "Waste code": wasteCodePrinted(ticket.wasteCode) }),
        ...(ticket.unmatchedReason === null ? {} : { "Waited for": UNMATCHED_LABELS[ticket.unmatchedReason] }),
        ...(route === undefined ? {} : { Route: route }),
        // The unload by its name in Weight Control, never its id.
        ...(ticket.unloadId === null ? {} : { Unload: nameVia(context, "unload", ticket.unloadId) }),
        ...(ticket.dismissedNote === null ? {} : { Dismissed: ticket.dismissedNote }),
      },
      related: [station, ...(route === undefined ? [] : [route])],
      allowedTransitions: [],
      projectIds: project === undefined ? [] : [project.webId],
      recordKind: WEIGHBRIDGE_RECORD_KIND,
      submittedValues: { status: ticket.status, ...(ticket.unmatchedReason === null ? {} : { unmatchedReason: ticket.unmatchedReason }), ...(ticket.unloadId === null ? {} : { unloadId: webIdOf("unload", ticket.unloadId) }) },
    }
  },
  kept: { path: "status", message: "A weighbridge ticket is the weighbridge's: match it to a route or dismiss it" },
  commands: {
    [MATCH_TICKET]: {
      toBody: (input, _record, context) => {
        const routeWebId = said(input, "routeId")
        const routeId = routeWebId === undefined ? undefined : context.resolve.serverIdOf(routeWebId)
        if (routeId === undefined) return refusal("routeId", "Pick a route the API holds")
        const fractionWebId = said(input, "wasteFractionId")
        const wasteFractionId = fractionWebId === undefined ? undefined : referencedServerId(fractionWebId, MASTER_DATA_KIND_DETAILS["waste-fraction"].prefix, context)
        if (wasteFractionId === undefined) return refusal("wasteFractionId", "Pick a waste fraction the API holds")
        return { routeId, wasteFractionId }
      },
      run: (client, serverId, body) => command<WeighbridgeTicket>(client, `/weighbridge-tickets/${serverId}/match`, body),
      refused: (record) => `${record.name} was not matched`,
      // The ticket is now its route's unload: Weight Control reads it.
      touches: [`${WEIGHTS_MODULE.workspaceId}.${WEIGHTS_MODULE.moduleId}`],
    },
    [DISMISS_TICKET]: {
      toBody: (input) => {
        const note = said(input, "note")
        return note === undefined ? refusal("note", "Say why the ticket is no route's") : { note }
      },
      run: (client, serverId, body) => command<WeighbridgeTicket>(client, `/weighbridge-tickets/${serverId}/dismiss`, body),
      refused: (record) => `${record.name} was not dismissed`,
    },
  },
}

/** Route Studio › Weighbridge: the tickets, read after the stations, the routes, the vehicles and the fractions they name. */
export const weighbridgeModule = { ...WEIGHBRIDGE_MODULE, resources: [weighbridgeTicketAdapter] } satisfies ServerModule
