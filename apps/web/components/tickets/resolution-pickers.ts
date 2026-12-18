"use client"
// The pickers the tickets' and the alerts' dialogs read (Issue #182, for
// #147): the command surfaces' own (`useRelationPickers`) — the project, the
// customer, the property, the agreement, the driver, the vehicle — and the
// rows Resolution names beside them: the accounts a ticket is assigned to
// (Users & roles), the routes and the re-collection's route (Route Studio),
// the containers, the shared points, the tickets themselves — an alert's
// ticket and a sub-ticket's parent — and the ticket teams (O30 of #290). Each reads the module the store loaded
// and offers nothing before it has answered.
//
// A picker hides no row by status — a status gates a new reference and never
// an existing one, and the API's 409 says why (#79) — but for one: the
// re-collection's route is picked among the routes that have not ended,
// which is the reference's own rule (#126), and its stop (#111) among that
// route's stops that are planned or collected — the API refuses a missed one
// — and a completion's product (#291 C3) among the project's not sold by the
// month, a recurring charge being no ticket's work; an optional pick offers
// None first, since a select cannot be emptied, and the product's None leaves
// the project's charge for the ticket's type, else its kind, to stand in.
// The stop a ticket is about (M6 of #293) is one of its route's, of any
// outcome: a missed one is what a complaint is about.
import { useEffect, useState } from "react"

import type { TicketAssignees } from "@waste/contracts/tickets"

import { useApiClient } from "@/components/platform/api-session-store"
import { useMeProjects, useModuleRecords } from "@/components/platform/business-record-store"
import { get, type ApiClient } from "@/lib/api/client"
import { serverIdIn } from "@/lib/records/fields"
import { useRelationPickers, type RelationPickers } from "@/components/platform/use-command-support"
import { moduleKeyOf } from "@/lib/modules/keys"
import { CONTAINERS_MODULE, ORGANISATION_MODULE } from "@/lib/data/containers"
import { PICKUPS_MODULE, ROUTES_MODULE } from "@/lib/data/routes"
import { isTicketTeamRecord } from "@/lib/api/records/ticket-teams"
import { isTicketTypeRecord } from "@/lib/api/records/ticket-types"
import { ACCESS_MODULE, recollectionStopOptions, TICKET_NUMBER_FACT, ticketAssigneeOptions, ticketFormFor, ticketKindLabel, TICKETS_MODULE, ticketStopOptions } from "@/lib/data/tickets"
import { AGREEMENTS_MODULE, isAgreementRecord } from "@/lib/data/agreements"
import { PRODUCTS_MODULE } from "@/lib/data/commercial"
import type { BusinessFormField, BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord, ModuleLocation } from "@/lib/data/business-modules"
import { keptOptions, keptValue } from "@/lib/data/place-pickers"
import { NO_ONE, SHARED_POINTS_MODULE } from "@/lib/data/properties"
import { ticketWorkProductOptions } from "@/lib/data/ticket-charges"
import { TICKET_TEAMS_MODULE } from "@/lib/data/ticket-teams"
import { isSoftDeleted } from "@/lib/prototype/record-visibility"

const keyOf = (location: ModuleLocation) => moduleKeyOf(location.workspaceId, location.moduleId)

/** A route has ended once it is completed or cancelled: no re-collection rides on it. */
const ENDED = new Set(["Completed", "Cancelled"])

/** A type's kind beside its name, under the kind's label; nothing where the name already says it ("Missed collection"). */
const typeKindSaid = (record: BusinessRecord): string | undefined => {
  const token = record.submittedValues?.kind
  const kind = typeof token === "string" && token !== "" ? ticketKindLabel(token) : record.facts.Kind
  return kind === undefined || kind.toLowerCase() === record.name.trim().toLowerCase() ? undefined : kind
}

const optionOf = (record: BusinessRecord, ...said: Array<string | undefined>): BusinessFormOption => ({
  value: record.id,
  label: [record.name, ...said, record.status === "Active" ? undefined : record.status].filter(Boolean).join(" · "),
})

const ticketOption = (record: BusinessRecord): BusinessFormOption => ({ value: record.id, label: [record.facts[TICKET_NUMBER_FACT], record.name, record.status].filter(Boolean).join(" · ") })

/** The rows of the project the form names, every row where it names none; a row of no project serves every one. */
const inProject = (records: readonly BusinessRecord[], projectId: string | undefined) =>
  records.filter((record) => !isSoftDeleted(record) && (projectId === undefined || !record.projectIds?.length || record.projectIds.includes(projectId)))

/** New ticket with the company's active types' fields (#545 of #544), read from the teams' module: each type's shown while it is the one picked. */
export function useTicketForm(): BusinessFormSchema {
  const types = useModuleRecords(TICKET_TEAMS_MODULE.workspaceId, TICKET_TEAMS_MODULE.moduleId)
  return ticketFormFor(types.records.filter((record) => isTicketTypeRecord(record) && record.status === "Active"))
}

/** One read of a project's assignees per signed-in client, however many pickers ask: the accounts change seldom, and a new sign-in reads them again. */
const ASSIGNEES_READ = new WeakMap<ApiClient, Map<string, Promise<readonly BusinessFormOption[]>>>()

function assigneesOf(client: ApiClient, projectId: string): Promise<readonly BusinessFormOption[]> {
  const reads = ASSIGNEES_READ.get(client) ?? new Map<string, Promise<readonly BusinessFormOption[]>>()
  ASSIGNEES_READ.set(client, reads)
  const held = reads.get(projectId)
  if (held !== undefined) return held
  const read = get<TicketAssignees>(client, `/ticket-assignees?projectId=${projectId}`).then((answer) => ticketAssigneeOptions(answer.items))
  // A read that failed is asked again by the next picker.
  read.catch(() => reads.delete(projectId))
  reads.set(projectId, read)
  return read
}

/**
 * Who a ticket of each of the person's projects may be assigned to, by name, for a role that reads no users (QA of the Pilot's demo):
 * `GET /ticket-assignees` per `/me` project, under the tickets' own grant, so Customer Service's Assign picker offers more than None.
 * Null until every project has answered, and while the role reads the users module itself, whose rows the picker offers instead.
 */
function useTicketAssignees(wanted: boolean): ReadonlyMap<string, readonly BusinessFormOption[]> | null {
  const client = useApiClient()
  // The person's projects as the project picker offers them: `/me`'s for a role that does not view the organisation, else the organisation's.
  const meProjects = useMeProjects()
  const organisation = useModuleRecords(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId)
  const projects = organisation.notGranted ? meProjects : organisation.records.filter((record) => record.id.startsWith("project-"))
  const key = projects.map((project) => project.id).join(",")
  const [read, setRead] = useState<{ key: string; byProject: ReadonlyMap<string, readonly BusinessFormOption[]> } | null>(null)
  useEffect(() => {
    if (!wanted || client === null || key === "") return
    let current = true
    const webIds = key.split(",")
    // Each project on its own: a project the role reads but works in none of is the API's 400, and offers nobody.
    void Promise.allSettled(webIds.map((webId) => assigneesOf(client, serverIdIn("project", webId)))).then((answers) => {
      if (!current) return
      setRead({ key, byProject: new Map(answers.flatMap((answer, index) => (answer.status === "fulfilled" ? [[webIds[index], answer.value] as const] : []))) })
    })
    return () => {
      current = false
    }
  }, [client, key, wanted])
  return wanted && read?.key === key ? read.byProject : null
}

export function useResolutionPickers(): RelationPickers {
  const base = useRelationPickers()
  const users = useModuleRecords(ACCESS_MODULE.workspaceId, ACCESS_MODULE.moduleId)
  const assignees = useTicketAssignees(users.notGranted)
  const routes = useModuleRecords(ROUTES_MODULE.workspaceId, ROUTES_MODULE.moduleId)
  const containers = useModuleRecords(CONTAINERS_MODULE.workspaceId, CONTAINERS_MODULE.moduleId)
  const points = useModuleRecords(SHARED_POINTS_MODULE.workspaceId, SHARED_POINTS_MODULE.moduleId)
  const agreements = useModuleRecords(AGREEMENTS_MODULE.workspaceId, AGREEMENTS_MODULE.moduleId)
  const tickets = useModuleRecords(TICKETS_MODULE.workspaceId, TICKETS_MODULE.moduleId)
  const pickups = useModuleRecords(PICKUPS_MODULE.workspaceId, PICKUPS_MODULE.moduleId)
  const products = useModuleRecords(PRODUCTS_MODULE.workspaceId, PRODUCTS_MODULE.moduleId)
  // The ticket teams (O30 of #290) and the ticket types (#545 of #544), one module: the API's alone, so no fixture stands in for one.
  const teams = useModuleRecords(TICKET_TEAMS_MODULE.workspaceId, TICKET_TEAMS_MODULE.moduleId)
  // The modules a dialog waits on. Not the stops: the re-collection's stop is
  // optional and a recollected completion's alone, so a Complete answering
  // otherwise is never held back by the stops' read — before it lands the
  // stop's picker offers None, the route alone.
  const own = new Map([
    [keyOf(ACCESS_MODULE), users],
    [keyOf(ROUTES_MODULE), routes],
    [keyOf(CONTAINERS_MODULE), containers],
    [keyOf(SHARED_POINTS_MODULE), points],
    [keyOf(TICKETS_MODULE), tickets],
    [keyOf(TICKET_TEAMS_MODULE), teams],
  ])

  /** The project's assignees, or every project's once each where the form names none. */
  const assigneesIn = (projectId: string | undefined): readonly BusinessFormOption[] => {
    if (assignees === null) return []
    if (projectId !== undefined) return assignees.get(projectId) ?? []
    const seen = new Map<string, BusinessFormOption>()
    for (const options of assignees.values()) for (const option of options) seen.set(option.value, option)
    return [...seen.values()].sort((x, y) => x.label.localeCompare(y.label))
  }

  const rowsFor = (field: BusinessFormField, projectId: string | undefined, values: BusinessFormValues): readonly BusinessFormOption[] | undefined => {
    const optional = (options: readonly BusinessFormOption[]) => (field.required ? options : [{ value: NO_ONE, label: "None" }, ...options])
    switch (field.id) {
      // An account of the company working in the project: one with every project, or this one among its own; a provider's account works through its provider.
      case "assigneeUserAccountId":
        // A role that reads no users picks among the accounts the tickets' own read names (`useTicketAssignees`).
        if (users.notGranted) return optional(assigneesIn(projectId))
        return optional(
          inProject(users.records, projectId)
            .filter((record) => record.recordKind === "User" && record.serviceProviderId === undefined)
            .map((record) => optionOf(record)),
        )
      case "routeId":
        return optional(inProject(routes.records, projectId).map((record) => optionOf(record, record.facts["Operating date"])))
      case "recollectionRouteId":
        return inProject(routes.records, projectId)
          .filter((record) => !ENDED.has(record.status))
          .map((record) => optionOf(record, record.facts["Operating date"]))
      // The stop of the picked route the re-collection is: none until a route is picked, then its stops still to collect or collected.
      case "recollectionPickupId":
        return recollectionStopOptions(pickups.records, typeof values.recollectionRouteId === "string" ? values.recollectionRouteId : undefined)
      // The stop a ticket is about: the picked route's, whatever their outcome.
      case "pickupId":
        return ticketStopOptions(pickups.records, typeof values.routeId === "string" ? values.routeId : undefined)
      // The product a re-collection's or a service's work is charged at: optional, so the dialog never waits on the products, as it never does on the stops.
      case "productId":
        return [{ value: NO_ONE, label: "None: the ticket kind's charge" }, ...ticketWorkProductOptions(products.records, projectId)]
      case "containerId":
        return optional(inProject(containers.records, projectId).map((record) => optionOf(record)))
      case "sharedCollectionPointId":
        return optional(inProject(points.records, projectId).map((record) => optionOf(record)))
      case "agreementId":
        return optional(inProject(agreements.records, projectId).filter(isAgreementRecord).map((record) => optionOf(record)))
      case "ticketId":
        return inProject(tickets.records, projectId).map(ticketOption)
      // The case a ticket is part of (7.10 of #290): a ticket of its project, optional.
      case "parentTicketId":
        return optional(inProject(tickets.records, projectId).map(ticketOption))
      // The team a new ticket waits with (O30 of #290): an active one, or None for no team; left blank, the project's default for the kind.
      case "teamId":
        return [{ value: NO_ONE, label: "None: no team" }, ...teams.records.filter((record) => isTicketTeamRecord(record) && record.status === "Active").map((record) => optionOf(record))]
      // The company's type of case a new ticket is of (#545 of #544), an active one, the teams' module keeping both; or None, to pick a kind for its default type.
      case "ticketTypeId":
        return [{ value: NO_ONE, label: "None: pick a kind" }, ...teams.records.filter((record) => isTicketTypeRecord(record) && record.status === "Active").map((record) => optionOf(record, typeKindSaid(record)))]
      default:
        return undefined
    }
  }

  const options = (field: BusinessFormField, values: BusinessFormValues, projectId?: string, opened?: BusinessFormValues): readonly BusinessFormOption[] => {
    const project = projectId ?? (typeof values.projectId === "string" && values.projectId !== "" ? values.projectId : undefined)
    const rows = rowsFor(field, project, values)
    if (rows !== undefined) return keptOptions(field, rows, keptValue(field.id, values, opened))
    const shared = base.options(field, values, projectId, opened)
    // An optional pick of the shared pickers — a property, a driver, a vehicle — takes None first as well.
    const optionalPick = field.type === "select" && !field.required && field.relation !== undefined && shared[0]?.value !== NO_ONE
    // A form opening on None has the shared picker keep it among its rows, by its bare value: None is offered once, first.
    return optionalPick ? [{ value: NO_ONE, label: "None" }, ...shared.filter((option) => option.value !== NO_ONE)] : shared
  }

  // A module the role does not view is nothing to wait for: its picker offers what the person has (Issue #217).
  const readyFor = (schema: BusinessFormSchema) =>
    base.readyFor(schema) &&
    schema.sections.every((section) =>
      section.fields.every((field) => {
        const state = field.relation === undefined ? undefined : own.get(keyOf(field.relation))
        if (state === undefined || state.ready) return true
        // The users a role does not view are no wait, but for the assignees the tickets' own read names in their place.
        return state.notGranted && (state !== users || assignees !== null)
      }),
    )

  return { readyFor, options, timezoneOf: base.timezoneOf }
}
