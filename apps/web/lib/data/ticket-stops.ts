// Book a stop on a ticket (O3c of #290): a container request answered by a
// delivery, an overflow by an emptying, a defective container by a repair or a
// swap. The dialog is Add stop's (`ROUTE_COMMAND_FORMS["add-stop"]`) with the
// route first — a planned or ready route of the ticket's project — and only
// the services the ticket's kind answers (`servicesAnswering`), opened on what
// the ticket is about; the input goes to the route picked as its Add stop,
// naming the ticket, and the API holds the ticket to the stop. A fly-tipping
// ticket (M12 of #293) is answered by a clearance at the ticket's own point:
// its dialog asks for the route, the point, the fraction collected and the
// note. The point is asked there and nowhere else — no form of the ticket's
// and no row of its details holds it — so it is saved on the ticket as the
// clearance is booked (`clearancePoint`), the API booking none without it.
import { isStopTicketKind, servicesAnswering, type StopTicketKind } from "@waste/domain/resolution/ticket-stops"
import { OPEN_TICKET_STATUSES, type TicketKind } from "@waste/domain/resolution/vocabulary"

import type { BusinessFormField, BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { PICKUP_SERVICE_LABELS } from "./pickup-services"
import { ROUTE_COMMAND_FORMS, STOP_AT_BULKY_BOOKING, STOP_AT_CONTAINER, STOP_AT_POINT, STOP_AT_PROPERTY } from "./routes"
import { pointFromText, pointText, TICKET_LOCATION, TICKET_LOCATION_FIELD } from "./ticket-location"

export const offersBookAStop = (kind: string, status: string): boolean => (OPEN_TICKET_STATUSES as readonly string[]).includes(status) && isStopTicketKind(kind as TicketKind)

const routeField = (options: readonly BusinessFormOption[]): BusinessFormField => ({
  id: "routeId",
  label: "Route",
  type: "select",
  required: true,
  options,
  description: options.length === 0 ? NO_ROUTE_TO_BOOK_ON : "A planned or ready route of the ticket's project; the stop goes after its last one.",
})

export const NO_ROUTE_TO_BOOK_ON = "No route of the ticket's project is planned or ready: make one in Route Studio, then book the stop."

/** Why Book a stop is not offered yet: the routes are being read, or the person's role reads none; undefined once they are read. */
export function bookAStopWaits(routes: { status: string } | null | undefined): string | undefined {
  if (routes === null || routes === undefined || routes.status === "not-granted") return "Your role does not see the routes a stop is booked on."
  return routes.status === "ready" ? undefined : "Reading the routes a stop may be booked on…"
}

/** Book a stop's dialog: the route, then Add stop's fields with only the services the ticket's kind answers; a work order is of a container, and a ticket's stop is never a bulky booking's. */
export function bookStopForm(kind: StopTicketKind, routes: readonly BusinessFormOption[]): BusinessFormSchema {
  const addStop = ROUTE_COMMAND_FORMS["add-stop"]
  if (kind === "fly-tipping") return clearanceForm(routes)
  const answers: readonly string[] = servicesAnswering(kind)
  const fields = addStop.sections.flatMap((section) => section.fields).filter((field) => field.id !== "bulkyBookingId").map((field): BusinessFormField => {
    if (field.id === "service") return { ...field, defaultValue: answers[0], options: field.options?.filter((option) => answers.includes(String(option.value))) }
    if (field.id === "stopAt") return { ...field, options: field.options?.filter((option) => answers.includes("empty") ? option.value !== STOP_AT_BULKY_BOOKING : option.value === STOP_AT_CONTAINER) }
    return field
  })
  return {
    ...addStop,
    title: "Book a stop",
    description: "A stop on a route that has not started, booked to answer this ticket: the ticket names it, and its completion services the ticket.",
    submitLabel: "Book stop",
    sections: [{ id: "command", title: "Book a stop", fields: [routeField(routes), ...fields] }],
    execution: { kind: "append-event", completionMessage: "The stop was booked." },
  }
}

/** Book a clearance (M12 of #293): the route, the point the fly-tipping lies at, the fraction the clearance collects and a note; the stop stands at the point. */
function clearanceForm(routes: readonly BusinessFormOption[]): BusinessFormSchema {
  const addStop = ROUTE_COMMAND_FORMS["add-stop"]
  const fieldOf = (id: string) => addStop.sections.flatMap((section) => section.fields).find((field) => field.id === id)
  const fraction = fieldOf("wasteFractionId")
  const note = fieldOf("note")
  if (fraction === undefined || note === undefined) throw new Error("Add stop's form has lost its fraction or its note")
  return {
    ...addStop,
    title: "Book a clearance",
    description: "A clearance on a route that has not started, at the location given here: the ticket names it, and its completion services the ticket.",
    submitLabel: "Book clearance",
    sections: [
      {
        id: "command",
        title: "Book a clearance",
        fields: [
          routeField(routes),
          { ...TICKET_LOCATION, required: true, description: "Where the fly-tipping lies, as latitude, longitude, as a map shows it: the driver drives to it." },
          { id: "service", label: "Service", type: "select", required: true, defaultValue: "clear", options: [{ value: "clear", label: PICKUP_SERVICE_LABELS.clear }] },
          { id: "wasteFractionId", label: fraction.label, type: fraction.type, relation: fraction.relation, required: true, description: "What the clearance collects, for the truck's compartments." },
          { ...note, description: "What the driver reads at the point: what lies there, how to reach it." },
        ],
      },
    ],
    execution: { kind: "append-event", completionMessage: "The clearance was booked." },
  }
}

const valueOf = (record: Pick<BusinessRecord, "submittedValues">, key: string) => {
  const value = record.submittedValues?.[key]
  return typeof value === "string" && value !== "" ? value : undefined
}

/** What Book a stop opens on: the first service the kind answers, and what the ticket is about — a defect's or an overflow's container, else an overflow's place; a request's container is the one delivered, picked from stock. */
export function bookStopValues(ticket: Pick<BusinessRecord, "submittedValues">): BusinessFormValues {
  const kind = (valueOf(ticket, "kind") ?? "") as TicketKind
  // A clearance stands at the ticket's point: the one it holds already, where a clearance was booked before, else asked for.
  if (kind === "fly-tipping") return { service: "clear", [TICKET_LOCATION_FIELD]: valueOf(ticket, TICKET_LOCATION_FIELD) ?? "" }
  const values: BusinessFormValues = { service: servicesAnswering(kind)[0] ?? "empty", stopAt: STOP_AT_CONTAINER }
  if (kind === "container-request") return values
  const containerId = valueOf(ticket, "containerId")
  if (containerId !== undefined) return { ...values, containerId }
  if (kind !== "overflow") return values
  const propertyId = valueOf(ticket, "propertyId")
  if (propertyId !== undefined) return { ...values, stopAt: STOP_AT_PROPERTY, propertyId }
  const sharedCollectionPointId = valueOf(ticket, "sharedCollectionPointId")
  return sharedCollectionPointId === undefined ? values : { ...values, stopAt: STOP_AT_POINT, sharedCollectionPointId }
}

/** The route picked and Add stop's input for it, naming the ticket by its web id. A clearance's point is the ticket's, never the stop's input (`clearancePoint`). */
export function bookStopInput(values: BusinessFormValues, ticketWebId: string): { routeId: string | undefined; input: BusinessFormValues } {
  const { routeId, ...rest } = values
  const input = Object.fromEntries(Object.entries(rest).filter(([key]) => key !== TICKET_LOCATION_FIELD))
  return { routeId: typeof routeId === "string" && routeId !== "" ? routeId : undefined, input: { ...input, ticketId: ticketWebId } }
}

/**
 * The point Book a clearance gave, where the ticket is to be given it before the clearance is booked: undefined where the
 * dialog asked for none (a stop that is no clearance), gave none that reads, or gave the one the ticket holds — a point
 * typed with fewer decimals is the same point.
 */
export function clearancePoint(values: BusinessFormValues, ticket: Pick<BusinessRecord, "submittedValues">): string | undefined {
  const typed = values[TICKET_LOCATION_FIELD]
  const given = typeof typed === "string" ? pointFromText(typed) : undefined
  if (given === undefined || given === null) return undefined
  const held = pointFromText(valueOf(ticket, TICKET_LOCATION_FIELD) ?? "")
  return held != null && pointText(held) === pointText(given) ? undefined : pointText(given)
}

export function bookableRoutes(routes: readonly BusinessRecord[], projectWebId: string | undefined): BusinessFormOption[] {
  const day = (route: BusinessRecord) => valueOf(route, "operatingDate") ?? ""
  return routes
    .filter((route) => (route.status === "Planned" || route.status === "Ready") && (projectWebId === undefined || (route.projectIds ?? []).includes(projectWebId)))
    .toSorted((a, b) => day(a).localeCompare(day(b)) || a.name.localeCompare(b.name))
    .map((route) => ({ value: route.id, label: `${route.name} · ${day(route)}` }))
}
