"use client"

import Link from "next/link"
import {
  Buildings,
  PencilSimple,
  Plus,
  Power,
} from "@phosphor-icons/react/dist/ssr"

import type {
  BusinessRecord,
  WorkspaceId,
} from "@/lib/data/business-modules"
import { contextCell } from "@/lib/data/context-columns"
import { workspaceHref } from "@/lib/data/workspace-href"
import type { ContextColumn } from "@/lib/modules/spec"
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge"
import { Button } from "@/components/ui/button"
import { PageActions, PageTopBar, PillTab, PillTabsList } from "@/components/page-layout"
import { Breadcrumbs } from "@/components/ui/breadcrumbs"
import { Parts } from "@/components/ui/parts"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  TablePagination,
  useTablePagination,
} from "@/components/ui/table-pagination"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { countedOf } from "@/lib/format/counts"
import { useServerModuleState } from "@/components/platform/business-record-store"
import { countOnceRead, relationshipCount, type RelationshipCount } from "@/lib/api/read-state"
import type { ModuleState } from "@/lib/api/records/server-records"
import type { ModuleLocation } from "@/lib/data/business-modules"
import { awaitedRowsSentence } from "@/lib/table-copy"
import { isInactiveProvider } from "@/lib/data/provider-money"
import { useTabParam } from "@/components/platform/use-tab-param"

/** The provider page's tabs, as the address names them. */
const PROVIDER_TABS = ["information", "users", "vehicles", "drivers", "service-areas", "prices"] as const

function providerStatusTone(status: string): StatusTone {
  // "Deactive"/"Inactive" contain the "active" substring, so they must be
  // classified before the positive match below.
  if (/deactive|inactive|deactivated|disabled/i.test(status)) {
    return "neutral"
  }
  if (/active|completed|approved/i.test(status)) {
    return "success"
  }
  if (/expiring|review|pending|upcoming/i.test(status)) {
    return "warning"
  }
  if (/terminated|expired|suspended|issue/i.test(status)) {
    return "destructive"
  }
  return "neutral"
}

function InformationItem({
  label,
  value,
}: {
  label: string
  value: string
}) {
  return (
    <div className="min-w-0 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium text-foreground">
        {value || "Not provided"}
      </dd>
    </div>
  )
}

/** Each count null while its module is being read, "—" where it will not be (`relationshipCount`, #726). */
type RelationshipCounts = { users: RelationshipCount; vehicles: RelationshipCount; drivers: RelationshipCount; serviceAreas: RelationshipCount }

const countRead = (count: RelationshipCount) => (count === null ? "Loading…" : String(count))

function ServiceProviderInformation({
  record,
  counts,
}: {
  record: BusinessRecord
  counts: RelationshipCounts
}) {
  const submitted = record.submittedValues ?? {}
  const submittedText = (fieldId: string) => {
    const value = submitted[fieldId]
    return typeof value === "string" ? value : ""
  }
  const companyInformation = [
    ["Legal company name", submittedText("legalName") || record.name],
    [
      "Registration number",
      submittedText("registrationNumber") || record.facts.CVR || "Not provided",
    ],
    ["Country", submittedText("country") || "Not provided"],
    ["Primary contact", submittedText("contactName") || "Not provided"],
    ["Contact email", submittedText("contactEmail") || "Not provided"],
    ["Relationship state", record.status],
  ] as const
  const relationshipInformation = [
    ["Service areas", countRead(counts.serviceAreas)],
    ["Users", countRead(counts.users)],
    ["Vehicles", countRead(counts.vehicles)],
    ["Drivers", countRead(counts.drivers)],
  ] as const

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-5 py-6 sm:px-7">
        <section className="border-b border-border pb-6">
          <p className="text-sm leading-6 text-muted-foreground">
            {record.description}
          </p>
        </section>

        <div className="grid gap-x-12 lg:grid-cols-2">
          <section className="py-6">
            <h2 className="text-sm font-semibold">Company information</h2>
            <dl className="mt-3 grid grid-cols-1 divide-y divide-border/60 sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0">
              {companyInformation.map(([label, value]) => (
                <InformationItem key={label} label={label} value={value} />
              ))}
            </dl>
          </section>

          <section className="border-t border-border py-6 lg:border-l lg:border-t-0 lg:pl-12">
            <h2 className="text-sm font-semibold">Service provider relationship</h2>
            <dl className="mt-3 grid grid-cols-1 divide-y divide-border/60 sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0">
              {relationshipInformation.map(([label, value]) => (
                <InformationItem key={label} label={label} value={value} />
              ))}
            </dl>
          </section>
        </div>

      </div>
    </div>
  )
}

type RelatedRecordsTableProps = {
  records: readonly BusinessRecord[]
  entityLabel: string
  contextColumns: readonly ContextColumn[]
  valueLabel: string
  emptyLabel: string
  actionLabel: string
  onCreate: () => void
  workspaceId?: WorkspaceId
  moduleId?: string
  /** The records' module as the store holds it (null on the browser's own path): no count and no empty sentence before it is read (#656). */
  state: ModuleState | null
}

function RelatedRecordsTable({
  records,
  state,
  entityLabel,
  contextColumns,
  valueLabel,
  emptyLabel,
  actionLabel,
  onCreate,
  workspaceId,
  moduleId,
}: RelatedRecordsTableProps) {
  const { page, setPage, pageCount, pageRows, totalCount } = useTablePagination(
    records,
  )
  const count = countOnceRead(records.length, state)
  const emptyMessage = awaitedRowsSentence(state) ?? emptyLabel

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="px-4 py-4 sm:px-5">
        <div className="overflow-hidden rounded-xl border border-border">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-2.5">
            <span className="text-xs text-muted-foreground">
              {count === null ? null : countedOf(count, entityLabel.toLowerCase())}
            </span>
            <Button size="sm" onClick={onCreate}>
              <Plus className="h-4 w-4" weight="bold" />
              {actionLabel}
            </Button>
          </div>
          <div className="overflow-x-auto">
            <Table className="min-w-[860px]">
              <TableHeader className="bg-muted/30">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-xs font-medium text-muted-foreground">
                    {entityLabel}
                  </TableHead>
                  {contextColumns.map((column) => (
                    <TableHead key={column.label} className="text-xs font-medium text-muted-foreground">
                      {column.label}
                    </TableHead>
                  ))}
                  <TableHead className="text-xs font-medium text-muted-foreground">
                    Status
                  </TableHead>
                  <TableHead className="text-xs font-medium text-muted-foreground">
                    {valueLabel}
                  </TableHead>
                  <TableHead className="text-xs font-medium text-muted-foreground">
                    Updated
                  </TableHead>
                  <TableHead className="w-16" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {records.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5 + contextColumns.length} className="h-52 text-center">
                      <Buildings className="mx-auto h-6 w-6 text-muted-foreground" />
                      <p className="mt-2 text-sm font-medium">{emptyMessage}</p>
                    </TableCell>
                  </TableRow>
                ) : (
                  pageRows.map((relatedRecord) => (
                    <TableRow key={relatedRecord.id} className="hover:bg-muted/60">
                      <TableCell className="min-w-[220px] py-3">
                        <p className="text-sm font-medium text-foreground">
                          {relatedRecord.name}
                        </p>
                      </TableCell>
                      {contextColumns.map((column) => (
                        <TableCell key={column.label} className="max-w-[240px] py-3 text-sm text-muted-foreground">
                          <Parts value={contextCell(relatedRecord, column)} className="line-clamp-2" />
                        </TableCell>
                      ))}
                      <TableCell className="py-3">
                        <StatusBadge outlined tone={providerStatusTone(relatedRecord.status)} className="rounded-full px-2 py-0.5 text-xs font-medium">
                          {relatedRecord.status}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="py-3 text-sm">
                        {relatedRecord.value}
                      </TableCell>
                      <TableCell className="py-3 text-sm text-muted-foreground">
                        {relatedRecord.updated}
                      </TableCell>
                      <TableCell className="py-3 text-right">
                        {workspaceId && moduleId ? (
                          <Button variant="ghost" size="sm" asChild>
                            <Link
                              href={workspaceHref({ workspaceId, moduleId }, relatedRecord.id)}
                            >
                              Open {entityLabel.toLowerCase()}
                            </Link>
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          <TablePagination
            page={page}
            pageCount={pageCount}
            totalCount={totalCount}
            onPageChange={setPage}
          />
        </div>
      </div>
    </div>
  )
}

/** A tab's count, drawn only once its module has been read (#656). */
function TabCount({ count }: { count: RelationshipCount }) {
  return count === null || count === "—" ? null : <span className="ml-1.5 text-xs text-muted-foreground">{count}</span>
}

export function ServiceProviderDetailsPage({
  record,
  users,
  vehicles,
  drivers,
  serviceAreas,
  serviceProviderPrices,
  usersAt,
  onBack,
  onCreate,
  onEdit,
  onMoveStatus,
}: {
  record: BusinessRecord
  users: readonly BusinessRecord[]
  /** The module the provider's users are read from: its own team for a provider's account, Settings' accounts for the office (#726). */
  usersAt: ModuleLocation
  vehicles: readonly BusinessRecord[]
  drivers: readonly BusinessRecord[]
  serviceAreas: readonly BusinessRecord[]
  serviceProviderPrices: readonly BusinessRecord[]
  onBack: () => void
  onCreate: (
    target: "user" | "vehicle" | "driver" | "service-area" | "service-provider-price",
  ) => void
  /** Opens the provider's edit form; absent where the viewer may not edit it. */
  onEdit?: () => void
  /** Deactivates an active provider or reactivates an inactive one (#739); absent where the viewer may not. */
  onMoveStatus?: () => void
}) {
  const inactive = isInactiveProvider(record)
  const [tab, setTab] = useTabParam(PROVIDER_TABS, "information")
  const states = {
    users: useServerModuleState(usersAt.workspaceId, usersAt.moduleId),
    vehicles: useServerModuleState("fleet", "vehicles"),
    drivers: useServerModuleState("fleet", "drivers"),
    serviceAreas: useServerModuleState("service-providers", "service-areas"),
    prices: useServerModuleState("commercial", "service-provider-prices"),
  }
  const counts = {
    users: relationshipCount(users.length, states.users),
    vehicles: relationshipCount(vehicles.length, states.vehicles),
    drivers: relationshipCount(drivers.length, states.drivers),
    serviceAreas: relationshipCount(serviceAreas.length, states.serviceAreas),
    prices: relationshipCount(serviceProviderPrices.length, states.prices),
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header>
        <PageTopBar>
          <div className="flex flex-wrap items-center gap-2">
            <Breadcrumbs
              items={[
                { label: "Service providers", onClick: onBack },
                { label: record.name },
              ]}
            />
            <StatusBadge outlined tone={providerStatusTone(record.status)} className="rounded-full text-xs">
              {record.status}
            </StatusBadge>
          </div>
        </PageTopBar>
      </header>

      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 px-4 py-3">
          <div className="min-w-0 overflow-x-auto">
            <PillTabsList>
              <PillTab value="information">
                Service provider information
              </PillTab>
              <PillTab value="users">
                Users <TabCount count={counts.users} />
              </PillTab>
              <PillTab value="vehicles">
                Vehicles <TabCount count={counts.vehicles} />
              </PillTab>
              <PillTab value="drivers">
                Drivers <TabCount count={counts.drivers} />
              </PillTab>
              <PillTab value="service-areas">
                Service areas <TabCount count={counts.serviceAreas} />
              </PillTab>
              <PillTab value="prices">
                Prices <TabCount count={counts.prices} />
              </PillTab>
            </PillTabsList>
          </div>
          {onEdit || onMoveStatus ? (
            <PageActions>
              {onEdit ? (
                <Button size="sm" variant="outline" onClick={onEdit}>
                  <PencilSimple className="h-4 w-4" />
                  Edit service provider
                </Button>
              ) : null}
              {onMoveStatus ? (
                <Button size="sm" variant="outline" onClick={onMoveStatus}>
                  <Power className="h-4 w-4" />
                  {inactive ? "Reactivate" : "Deactivate"}
                </Button>
              ) : null}
            </PageActions>
          ) : null}
        </div>

        <TabsContent value="information" className="mt-0 min-h-0 flex-1">
          <ServiceProviderInformation record={record} counts={counts} />
        </TabsContent>
        <TabsContent value="users" className="mt-0 min-h-0 flex-1">
          <RelatedRecordsTable
            records={users}
            state={states.users}
            entityLabel="User"
            contextColumns={[{ label: "Role", facts: ["Role", "Service provider role", "Roles"] }, { label: "Projects" }]}
            valueLabel="Access"
            emptyLabel="No service provider users"
            actionLabel="Add user"
            onCreate={() => onCreate("user")}
          />
        </TabsContent>
        <TabsContent value="vehicles" className="mt-0 min-h-0 flex-1">
          <RelatedRecordsTable
            records={vehicles}
            state={states.vehicles}
            entityLabel="Vehicle"
            contextColumns={[{ label: "Type" }, { label: "Home depot" }]}
            valueLabel="Availability"
            emptyLabel="No service provider vehicles"
            actionLabel="Add Vehicle"
            onCreate={() => onCreate("vehicle")}
            workspaceId="fleet"
            moduleId="vehicles"
          />
        </TabsContent>
        <TabsContent value="drivers" className="mt-0 min-h-0 flex-1">
          <RelatedRecordsTable
            records={drivers}
            state={states.drivers}
            entityLabel="Driver"
            contextColumns={[{ label: "Employment" }, { label: "App access" }]}
            valueLabel="Availability"
            emptyLabel="No service provider drivers"
            actionLabel="Add Driver"
            onCreate={() => onCreate("driver")}
            workspaceId="fleet"
            moduleId="drivers"
          />
        </TabsContent>
        <TabsContent value="service-areas" className="mt-0 min-h-0 flex-1">
          <RelatedRecordsTable
            records={serviceAreas}
            state={states.serviceAreas}
            entityLabel="Service area"
            contextColumns={[{ label: "Code" }, { label: "Waste fractions" }]}
            valueLabel="Effective period"
            emptyLabel="No assigned service areas"
            actionLabel="Award service area"
            onCreate={() => onCreate("service-area")}
            workspaceId="service-providers"
            moduleId="service-areas"
          />
        </TabsContent>
        <TabsContent value="prices" className="mt-0 min-h-0 flex-1">
          <RelatedRecordsTable
            records={serviceProviderPrices}
            state={states.prices}
            entityLabel="Service provider price"
            contextColumns={[{ label: "Service area" }, { label: "Valid from" }, { label: "Valid to" }]}
            valueLabel="Current fee"
            emptyLabel="No service provider prices"
            actionLabel="New service provider price"
            onCreate={() => onCreate("service-provider-price")}
            workspaceId="commercial"
            moduleId="service-provider-prices"
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
