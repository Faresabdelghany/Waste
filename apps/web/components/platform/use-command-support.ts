"use client"
// What the command surfaces share (Issue #181): the pickers their dialogs
// name other modules' rows by — since #184 the customers, the properties and
// the subscriptions too, their words in lib/data/place-pickers.ts, and since
// #111 the containers and the shared points a route's added stop collects
// at, and since O5 of #290 the service provider a route's Assign names — whether a surface's own module and its forms'
// modules have answered, a read of one row's appended history (a container's
// ledger, an allocation's events) from the API, and opening a row made.
//
// A picker reads the module the store loaded: a switched module's rows once
// the API has answered and nothing before (`useModuleRecords` on the Pilot),
// a module not switched yet its fixtures, which the adapter then refuses by
// name since the API holds no such row. A row is listed with its status
// beside its name; a field whose relation names the statuses the API takes a
// new reference in (`allowedStatuses`: a warehouse a movement arrives at, a
// property or a point a subscription or a stop is delivered at) offers those
// alone, of the form's project (`referableRows`, #746, #748) — a status gates
// a new reference and never an existing one (#79), so the value a form opens
// with stays offered, by its name.
import { useCallback, useEffect, useMemo, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

import type { ApiClient } from "@/lib/api/client"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import { calendarProjectsOf, projectServerIdIn, projectTimezoneIn } from "@/lib/api/records/me-projects"
import { depotAdapter, unloadingStationAdapter } from "@/lib/api/records/places"
import { CONTAINERS_MODULE, ORGANISATION_MODULE, WAREHOUSES_MODULE } from "@/lib/data/containers"
import { serviceProviderAdapter } from "@/lib/api/records/organisation"
import { askedAgain, READ_RETRY_DELAYS_MS, type CommandOutcome, type WriteOutcome } from "@/lib/api/records/server-records"
import { AGREEMENTS_MODULE } from "@/lib/data/agreements"
import { DEPOTS_MODULE, DRIVERS_MODULE, VEHICLES_MODULE } from "@/lib/data/allocations"
import { worthAWarning, vehicleOptionLabel } from "@/lib/records/vehicle-warning"
import type { BusinessFormField, BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import { type BusinessRecord, type ModuleLocation, type WorkspaceId } from "@/lib/data/business-modules"
import { MASTER_DATA_MODULE, masterDataKindOf } from "@/lib/data/master-data"
import type { MasterDataKind } from "@/lib/data/master-data-kinds"
import { fleetAndPlaceRows, issueSubscriptionOptions, keptOptions, keptValue, optionalRowOptions, referableRows, rowOptions, stopContainerRows, subscriptionOptions } from "@/lib/data/place-pickers"
import { PRODUCTS_MODULE } from "@/lib/data/commercial"
import { dayInTimezone } from "@waste/domain/clock"
import { isIsoDate } from "@waste/domain/days"
import { providerTakesNewWork, SERVICE_PROVIDERS_MODULE } from "@/lib/data/provider-money"
import { STOP_AT_CONTAINER } from "@/lib/data/routes"
import { CONTACTS_MODULE, pointTakesNewPlacements, PROPERTIES_MODULE, SHARED_POINTS_MODULE } from "@/lib/data/properties"
import { moduleParams } from "@/lib/data/workspace-href"
import { isSoftDeleted } from "@/lib/prototype/record-visibility"
import { NAME_AWAITED, NAME_UNKNOWN } from "@/lib/records/fields"

import { useApiClient, useApiSession } from "@/components/platform/api-session-store"
import { useBusinessRecordStore, useMeProjects, useModuleRecords, useServerModuleState, whenSaved, type SavedOutcome } from "@/components/platform/business-record-store"
import type { CommandInput } from "@/lib/api/records/adapter"

/** What a command the API took answers: the row as the API now holds it. */
export type CommandDone = Extract<CommandOutcome, { kind: "done" }>

/**
 * A row's commands and writes sent one at a time from its surface: `busy`
 * while one is out, `version` bumped after each the API took, so the row's
 * own reads (`useRowHistory`: a ledger, a history, a route's stops) are read
 * again. `run` sends a command and tells `done` what the API answered; `save`
 * waits on a write the surface made and tells `done` it landed. A refusal is
 * the store's toast, in the API's words, and the surface stands as it was.
 */
export function useCommandRunner(module: ModuleLocation, recordId: string): {
  busy: boolean
  version: number
  run: (name: string, input: CommandInput | undefined, done: (outcome: CommandDone) => void) => void
  save: (outcome: Promise<WriteOutcome> | undefined, done: (saved: SavedOutcome | undefined) => void) => void
} {
  const { sendCommand } = useBusinessRecordStore()
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const bump = () => setVersion((current) => current + 1)
  const run = (name: string, input: CommandInput | undefined, done: (outcome: CommandDone) => void) => {
    if (busy) return
    setBusy(true)
    void sendCommand(module.workspaceId, module.moduleId, recordId, name, input).then((outcome) => {
      setBusy(false)
      if (outcome.kind !== "done") return
      bump()
      done(outcome)
    })
  }
  const save = (outcome: Promise<WriteOutcome> | undefined, done: (saved: SavedOutcome | undefined) => void) => {
    setBusy(true)
    whenSaved(
      outcome,
      (saved) => {
        done(saved)
        bump()
      },
      () => setBusy(false),
    )
  }
  return { busy, version, run, save }
}

const keyOf = (location: ModuleLocation) => `${location.workspaceId}.${location.moduleId}`

const MASTER_KIND_BY_FIELD: Readonly<Record<string, MasterDataKind>> = {
  containerType: "container-type",
  wasteFraction: "waste-fraction",
  wasteFractionId: "waste-fraction",
  deliveryFractionId: "waste-fraction",
  plannedFraction: "waste-fraction",
  serviceFrequencyId: "service-frequency",
  decommissionReasonId: "decommission-reason",
}

const optionOf = (record: BusinessRecord, withStatus: boolean): BusinessFormOption => ({ value: record.id, label: withStatus ? `${record.name} · ${record.status}` : record.name })

export type RelationPickers = {
  /** Whether every module a form's relation fields read has answered: one module that failed holds back only the forms that pick from it. */
  readyFor: (schema: BusinessFormSchema) => boolean
  /**
   * The options a relation field offers, by its id; a frequency, a member
   * property, a container, a shared point, a vehicle, a trailer, a driver or a
   * depot only of the project the form names (or `projectId`). `opened` is
   * what the dialog opened with, the one value kept offered though no row
   * holds it (`keptValue`): `{}` for a create. `issuing` is the container
   * Issue into service puts into service, whose subscriptions are the ones
   * its type and their quantity take (#754).
   */
  options: (field: BusinessFormField, values: BusinessFormValues, projectId?: string, opened?: BusinessFormValues, issuing?: BusinessRecord) => readonly BusinessFormOption[]
  /** The timezone of a project, by its web id, as the organisation module holds it. */
  timezoneOf: (projectId: string | undefined) => string | undefined
}

export function useRelationPickers(): RelationPickers {
  const organisation = useModuleRecords(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId)
  const master = useModuleRecords(MASTER_DATA_MODULE.workspaceId, MASTER_DATA_MODULE.moduleId)
  const warehouses = useModuleRecords(WAREHOUSES_MODULE.workspaceId, WAREHOUSES_MODULE.moduleId)
  const vehicles = useModuleRecords(VEHICLES_MODULE.workspaceId, VEHICLES_MODULE.moduleId)
  const drivers = useModuleRecords(DRIVERS_MODULE.workspaceId, DRIVERS_MODULE.moduleId)
  const depots = useModuleRecords(DEPOTS_MODULE.workspaceId, DEPOTS_MODULE.moduleId)
  const contacts = useModuleRecords(CONTACTS_MODULE.workspaceId, CONTACTS_MODULE.moduleId)
  const properties = useModuleRecords(PROPERTIES_MODULE.workspaceId, PROPERTIES_MODULE.moduleId)
  const agreements = useModuleRecords(AGREEMENTS_MODULE.workspaceId, AGREEMENTS_MODULE.moduleId)
  const containers = useModuleRecords(CONTAINERS_MODULE.workspaceId, CONTAINERS_MODULE.moduleId)
  const points = useModuleRecords(SHARED_POINTS_MODULE.workspaceId, SHARED_POINTS_MODULE.moduleId)
  const providers = useModuleRecords(SERVICE_PROVIDERS_MODULE.workspaceId, SERVICE_PROVIDERS_MODULE.moduleId)
  const products = useModuleRecords(PRODUCTS_MODULE.workspaceId, PRODUCTS_MODULE.moduleId)
  // A role that does not view the organisation picks from `/me`'s projects (Issue #217).
  const meProjects = useMeProjects()
  const timezoneOf = useProjectTimezoneOf()
  const byKey = new Map([
    [keyOf(ORGANISATION_MODULE), organisation],
    [keyOf(MASTER_DATA_MODULE), master],
    [keyOf(WAREHOUSES_MODULE), warehouses],
    [keyOf(VEHICLES_MODULE), vehicles],
    [keyOf(DRIVERS_MODULE), drivers],
    [keyOf(DEPOTS_MODULE), depots],
    [keyOf(CONTACTS_MODULE), contacts],
    [keyOf(PROPERTIES_MODULE), properties],
    [keyOf(AGREEMENTS_MODULE), agreements],
    [keyOf(CONTAINERS_MODULE), containers],
    [keyOf(SHARED_POINTS_MODULE), points],
    [keyOf(SERVICE_PROVIDERS_MODULE), providers],
  ])
  const live = (records: readonly BusinessRecord[]) => records.filter((record) => !isSoftDeleted(record))
  // The places module holds the depots and the unloading stations: each field offers its own kind (#179).
  const places = live(depots.records)
  const fleetAndPlaces = { fleet: live(vehicles.records), drivers: live(drivers.records), depots: places.filter(depotAdapter.owns), stations: places.filter(unloadingStationAdapter.owns) }
  const rowsFor = (field: BusinessFormField, values: BusinessFormValues, projectId?: string, issuing?: BusinessRecord): readonly BusinessFormOption[] => {
    const kind = MASTER_KIND_BY_FIELD[field.id]
    if (kind !== undefined) {
      const project = projectId ?? (typeof values.projectId === "string" ? values.projectId : undefined)
      return live(master.records)
        .filter((record) => masterDataKindOf(record) === kind)
        .filter((record) => kind !== "service-frequency" || project === undefined || record.projectIds?.includes(project))
        .map((record) => optionOf(record, false))
    }
    const project = projectId ?? (typeof values.projectId === "string" && values.projectId !== "" ? values.projectId : undefined)
    // A party, a responsible customer: any Customer of the company, a person or an organisation alike; None first where one pick is optional.
    if (field.relation !== undefined && keyOf(field.relation) === keyOf(CONTACTS_MODULE)) {
      return field.type === "select" && !field.required ? optionalRowOptions(live(contacts.records)) : rowOptions(live(contacts.records))
    }
    const ofProject = (records: readonly BusinessRecord[]) => referableRows(field, live(records), project)
    // A member property: the form's project's, since a set holds its own project's properties alone; a stop's, an active one (`allowedStatuses`).
    if (field.relation !== undefined && keyOf(field.relation) === keyOf(PROPERTIES_MODULE)) return rowOptions(ofProject(properties.records))
    // A container or a shared point a route's added stop collects at (#111): the route's project's, with its status beside it; Add stop's container one its placement serves (`stopContainerRows`).
    if (field.relation !== undefined && keyOf(field.relation) === keyOf(CONTAINERS_MODULE)) {
      const rows = ofProject(containers.records)
      return (field.id === "containerId" && values.stopAt === STOP_AT_CONTAINER ? stopContainerRows(rows, values.service) : rows).map((record) => optionOf(record, true))
    }
    // A placement's or a subscription's point (`sharedPointId`) is a new reference, which a draft or a closed point refuses, and so is a stop's (`allowedStatuses`); a ticket may name any.
    if (field.relation !== undefined && keyOf(field.relation) === keyOf(SHARED_POINTS_MODULE)) {
      const rows = ofProject(points.records)
      return (field.id === "sharedPointId" ? rows.filter(pointTakesNewPlacements) : rows).map((record) => optionOf(record, true))
    }
    // A crew and a route's ends (#673): the vehicles, trailers, drivers and depots of the form's project, as the API takes them, and the company's unloading stations; a route's in the statuses the API takes (#759).
    const crew = fleetAndPlaceRows(field, fleetAndPlaces, project)
    // A vehicle or a trailer in maintenance or unavailable is offered, as the domain plans with one, marked so (`vehicleOptionLabel`); its form warns once it is picked.
    if (crew !== undefined) return crew.map((record) => (worthAWarning(record) && field.relation !== undefined && keyOf(field.relation) === keyOf(VEHICLES_MODULE) ? { value: record.id, label: vehicleOptionLabel(record) } : optionOf(record, true)))
    // The company a route's Assign names as the one that runs it (O5 of #290): the service providers themselves, not their child rows.
    // An inactive provider takes no new work (#739); the one a form opens with stays offered (`options`, below).
    if (field.relation !== undefined && keyOf(field.relation) === keyOf(SERVICE_PROVIDERS_MODULE)) return live(providers.records).filter((record) => serviceProviderAdapter.owns(record) && providerTakesNewWork(record)).map((record) => optionOf(record, false))
    switch (field.id) {
      case "subscriptionId": {
        if (issuing === undefined) return subscriptionOptions(live(agreements.records), project)
        // Issue into service (#754): the subscriptions whose product takes the container's type and collects the fraction picked (#792), a full one disabled saying so, counted from its first day in service — today until one is picked.
        const timezone = timezoneOf(project)
        const from = typeof values.validFrom === "string" && isIsoDate(values.validFrom) ? values.validFrom : dayInTimezone(new Date(), timezone ?? "UTC")
        const fraction = typeof values.wasteFractionId === "string" && values.wasteFractionId !== "" ? values.wasteFractionId : undefined
        return issueSubscriptionOptions(live(agreements.records), { products: live(products.records), containers: live(containers.records) }, issuing, project, from, fraction)
      }
      case "projectId":
        return (organisation.notGranted ? meProjects : live(organisation.records).filter((record) => record.id.startsWith("project-"))).map((record) => optionOf(record, false))
      // A warehouse a movement arrives at (#746): the form's project's, active or restricted (`allowedStatuses`).
      case "warehouseId":
        return referableRows(field, live(warehouses.records), project).map((record) => optionOf(record, true))
      default:
        return field.options ?? []
    }
  }
  // The value a form opens with stays offered, by its name where its module
  // holds the row and as its id chip where not: an existing reference is never refused.
  const nameIn = (field: BusinessFormField) => (value: string) => {
    const record = field.relation === undefined ? undefined : byKey.get(keyOf(field.relation))?.records.find((candidate) => candidate.id === value)
    return record === undefined ? undefined : optionOf(record, true).label
  }
  const options = (field: BusinessFormField, values: BusinessFormValues, projectId?: string, opened?: BusinessFormValues, issuing?: BusinessRecord): readonly BusinessFormOption[] =>
    keptOptions(field, rowsFor(field, values, projectId, issuing), keptValue(field.id, values, opened), nameIn(field))
  // A module the role does not view is nothing to wait for: its picker offers what the person has, and the rest of the form stands (Issue #217).
  const answered = (state: { ready: boolean; notGranted: boolean } | undefined) => state === undefined || state.ready || state.notGranted
  const readyFor = (schema: BusinessFormSchema) =>
    schema.sections.every((section) => section.fields.every((field) => field.relation === undefined || answered(byKey.get(keyOf(field.relation)))))
  return { readyFor, options, timezoneOf }
}

/** A project's timezone by its web id: the organisation module's, else `/me`'s project, which a role without configure.organization reads (`projectTimezoneIn`, #721). */
export function useProjectTimezoneOf(): (projectId: string | undefined) => string | undefined {
  const organisation = useModuleRecords(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId).records
  const { me } = useApiSession()
  const meProjects = me?.projects
  return useCallback((projectId: string | undefined) => projectTimezoneIn(projectId, organisation, meProjects), [organisation, meProjects])
}

/** A project's server id by its web id: the organisation module's, else `/me`'s project, which a role without configure.organization reads (`projectServerIdIn`, #793). */
export function useProjectServerIdOf(): (projectId: string | undefined) => string | undefined {
  const organisation = useServerModuleState(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId)
  const { me } = useApiSession()
  const meProjects = me?.projects
  return useCallback((projectId: string | undefined) => projectServerIdIn(projectId, organisation, meProjects), [organisation, meProjects])
}

/**
 * The project records a project's calendar and clock are read from (#777):
 * the organisation's, and for a role that views none `/me`'s, each carrying
 * its timezone, its weekend and its holiday list's days — never a default
 * weekend or an empty list standing in for a project the role cannot read.
 */
export function useCalendarProjects(): readonly BusinessRecord[] {
  const organisation = useModuleRecords(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId).records
  const meProjects = useMeProjects()
  return useMemo(() => calendarProjectsOf(organisation, meProjects), [organisation, meProjects])
}

/** A project's timezone: for a surface that shows times on the project's clock and picks no rows (`useRelationPickers` reads every module a picker may name). */
export function useProjectTimezone(projectId: string | undefined): string | undefined {
  return useProjectTimezoneOf()(projectId)
}

/** Whether a surface's own module reads the API's rows now: on the Pilot, nothing is written or commanded through it before, nor after its load failed. */
export function useModuleReady(location: ModuleLocation): boolean {
  return useModuleRecords(location.workspaceId, location.moduleId).ready
}

/** The name a switched module's row goes by, from its server id: "…" while the module is still being read, "—" where it holds no such row or is not read for the role — never its id chip (#720). */
export function useServerNames(location: ModuleLocation): (serverId: string) => string {
  const state = useServerModuleState(location.workspaceId, location.moduleId)
  const unnamed = state !== null && (state.status === "idle" || state.status === "loading") ? NAME_AWAITED : NAME_UNKNOWN
  return (serverId) => {
    for (const [webId, id] of state?.serverIds ?? []) {
      if (id === serverId) return state?.records.find((record) => record.id === webId)?.name ?? unnamed
    }
    return unnamed
  }
}

/** A switched module's rows by server id, keyed once per read of the module: what a line naming its row by server id looks it up by, in constant time. */
export function useRecordsByServerId(location: ModuleLocation): (serverId: string) => BusinessRecord | undefined {
  const state = useServerModuleState(location.workspaceId, location.moduleId)
  const byServerId = useMemo(() => {
    const byWebId = new Map((state?.records ?? []).map((record) => [record.id, record]))
    const keyed = new Map<string, BusinessRecord>()
    for (const [webId, serverId] of state?.serverIds ?? []) {
      const record = byWebId.get(webId)
      if (record !== undefined) keyed.set(serverId, record)
    }
    return keyed
  }, [state])
  return (serverId) => byServerId.get(serverId)
}

/** A project's record, by its web id, from the organisation the store loaded: its name, its currency and its timezone; undefined until it is read. */
export function useProjectRecords(): (projectWebId: string | undefined) => BusinessRecord | undefined {
  const state = useServerModuleState(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId)
  return (projectWebId) => (projectWebId === undefined ? undefined : state?.records.find((record) => record.id === projectWebId))
}

/**
 * Opens a row of the module in the workspace's details, through the address
 * bar's `?record=` the workspace reads: what a create surface does once the
 * API has answered, as the generic create path opens what it made. The
 * minted id is the row's for the session (server-records.ts, `withCreated`).
 */
export function useOpenRecord(moduleId: string): (recordId: string) => void {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  return (recordId) => {
    router.push(`${pathname}?${moduleParams(moduleId, recordId, new URLSearchParams(searchParams.toString())).toString()}`, { scroll: false })
  }
}

type Read<T> = { key: string; rows: T[] | null; problem: string | null }

/**
 * One row's appended history read from the API — `read(client, serverId)` —
 * again whenever `version` moves: the surface bumps it after each command or
 * write it sent, since a movement need not change anything the row shows
 * (a transfer between two warehouses keeps the status) nor its stamps.
 * Nothing until the row is on the API. A read that failed on the way is asked
 * again first (`READ_RETRY_DELAYS_MS`).
 */
export function useRowHistory<T>(workspaceId: WorkspaceId, moduleId: string, record: BusinessRecord, version: number | string, read: (client: ApiClient, serverId: string) => Promise<T[]>, { keepWhileReading = false }: { keepWhileReading?: boolean } = {}): { rows: T[] | null; problem: string | null } {
  const client = useApiClient()
  const serverId = useServerModuleState(workspaceId, moduleId)?.serverIds.get(record.id)
  const key = `${serverId ?? ""}|${version}`
  const [state, setState] = useState<Read<T>>({ key: "", rows: null, problem: null })
  useEffect(() => {
    if (client === null || serverId === undefined) return
    let current = true
    // A read failed on the way — no answer, a 5xx — is asked again before it is told, as a module's lists are (#679): the page's first reads go out together (#721).
    askedAgain(() => read(client, serverId), () => current, READ_RETRY_DELAYS_MS).then(
      (rows) => current && rows !== undefined && setState({ key, rows, problem: null }),
      (error: unknown) => current && setState({ key, rows: null, problem: problemSentence(problemOfError(error)) }),
    )
    return () => {
      current = false
    }
  }, [client, key, read, serverId])
  if (state.key === key) return { rows: state.rows, problem: state.problem }
  // A read again of the same row may keep showing what the last read answered until it lands, so a table watched on a cadence does not blank on every read.
  return keepWhileReading && state.rows !== null && state.key.startsWith(`${serverId ?? ""}|`) ? { rows: state.rows, problem: null } : { rows: null, problem: null }
}
