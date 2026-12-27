"use client"
// Settings › Commercial (Issue #185, slice 10 of #81, for #148): the
// products, `commercial.products` as the API holds them, and the price lists,
// the kind of `commercial.price-rows` the API grants `/price-lists` under.
// The zones, service levels, customer types and surcharge rules the prototype
// kept beside them are gone with their browser store: a zone is a planning
// area, a customer type is a customer's kind, and a service level and a
// surcharge have no home on the wire (#127).
//
// Nothing is shown until the module has answered, and a write waits on the
// API's answer with the dialog open, its refusal the store's toast (`whenSaved`).
// The forms are lib/data/commercial-forms.ts', their fields the adapters'
// keys. A list is never deleted: it ends on its last day in force.
//
// On the Pilot a list's row offers Apply index (#291 C8): the dialog previews
// what each of its rows becomes from a day and applies it, and the rows and
// the products' default prices are read again once it lands.
import { rowOpens } from "@/components/platform/row-opens"
import { useGrants } from "@/components/platform/use-grants"
import { writesOn } from "@/lib/modules/grants"
import { useMemo, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { ArrowSquareOut, PencilSimple, Percent, Plus } from "@phosphor-icons/react/dist/ssr"

import { StatusBadge } from "@/components/ui/status-badge"
import { Button } from "@/components/ui/button"
import { Parts, partsOf } from "@/components/ui/parts"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TablePagination, useTablePagination } from "@/components/ui/table-pagination"
import { AssetPanelShell, EmptyRow, RecordsSection } from "@/components/settings/settings-pane-kit"
import { useApiClient } from "@/components/platform/api-session-store"
import { BusinessRecordFormDialog } from "@/components/platform/business-record-form-dialog"
import { useProjectNarrowing } from "@/components/platform/project-choice-store"
import { useBusinessRecordStore, useModuleRecords, useServerModuleState, whenSaved } from "@/components/platform/business-record-store"
import { recordStatusTone } from "@/components/platform/business-record-views"
import { ApplyIndexDialog } from "@/components/waste/commands/apply-index-dialog"
import { useCommercialPickers } from "@/components/waste/commands/commercial-pickers"
import { useProjectRecords, useRecordsByServerId, useServerNames } from "@/components/platform/use-command-support"
import { densityClass, detailsColumn, listView, RECENT_ORDERS, RecordToolbar, sortByView } from "@/components/platform/record-toolbar"
import { type BusinessViewOptions } from "@/components/platform/business-view-options-popover"
import { cn } from "@/lib/utils"
import { type BusinessFilters, emptyBusinessFilters, type FilterValueReaders, matchesBusinessFilters, singleFilterValue } from "@/lib/prototype/business-filters"
import { typed } from "@/lib/records/fields"
import { indexPriceList } from "@/lib/api/records/indexation"
import { dayIn } from "@/lib/format/clock"

import type { BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { isPriceListRecord, isPriceRowRecord, PRICE_ROWS_MODULE, PRODUCTS_MODULE } from "@/lib/data/commercial"
import { createPriceListRecord, createProductRecord, formValuesOf, PRICE_LIST_FORM, priceListEditForm, priceListFills, PRODUCT_FORM, productEditForm, productFormValues, updatePriceListRecord, updateProductRecord } from "@/lib/data/commercial-forms"
import { moduleAnswered, moduleReadSentence } from "@/lib/api/read-state"

function emptyMessageOf(answer: ReturnType<typeof useModuleRecords>, noun: string, filtered: boolean): { message: string; hint?: string } {
  const message = moduleReadSentence(answer, noun) ?? (filtered ? `No ${noun} match this search.` : `No ${noun} yet.`)
  return answer.notGranted && !answer.pending ? { message, hint: answer.problem?.detail } : { message }
}

/** A dialog open on a snapshot of the row, or on a new one. */
type Editing = { schema: BusinessFormSchema; values: BusinessFormValues; record: BusinessRecord | null }

const PRODUCT_READERS: FilterValueReaders = { statuses: (record) => singleFilterValue(record.status), types: (record) => singleFilterValue(record.facts.Type) }

/** Settings › Commercial › Products: the catalogue as the API holds it, created and edited here. */
export function ProductsPane() {
  const { upsertRecord } = useBusinessRecordStore()
  const pickers = useCommercialPickers()
  const answer = useModuleRecords(PRODUCTS_MODULE.workspaceId, PRODUCTS_MODULE.moduleId)
  // The products listed: the sidebar switcher's project's and the company-wide ones once it has chosen one (insight-4).
  const narrowing = useProjectNarrowing()
  const products = narrowing.narrow(answer.records)
  // The products are `commercial.products`: an Operations Manager or a Customer Service reads them and writes none.
  const writes = writesOn(useGrants(), "commercial.products")
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<BusinessFilters>(emptyBusinessFilters)
  const [view, setView] = useState<BusinessViewOptions>(() => listView("updated"))
  const [editing, setEditing] = useState<Editing | null>(null)
  const editProduct = (product: BusinessRecord) => setEditing({ schema: productEditForm(product), values: productFormValues(product), record: product })
  const [saving, setSaving] = useState(false)

  const filtered = sortByView(
    products
      .filter((record) => [record.name, record.facts.Type, record.facts["Invoice code"], record.facts["Waste fraction"]].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
      .filter((record) => matchesBusinessFilters(record, filters, PRODUCT_READERS)),
    view,
    (record) => record.name,
    () => "",
  )
  const { page, setPage, pageCount, pageRows, totalCount } = useTablePagination(filtered)

  const save = (values: BusinessFormValues) => {
    if (saving || editing === null) return
    const record = editing.record === null ? createProductRecord(values, Date.now()) : updateProductRecord(editing.record, values)
    setSaving(true)
    whenSaved(
      upsertRecord(PRODUCTS_MODULE.workspaceId, PRODUCTS_MODULE.moduleId, record),
      () => {
        setEditing(null)
        toast.success(editing.record === null ? "Product created" : "Product updated", { description: editing.record === null ? `${record.name} is in the catalogue: add its price in Price Engine with Add price.` : `${record.name} was updated.` })
      },
      () => setSaving(false),
    )
  }

  const narrowed = products.length > 0
  const empty = emptyMessageOf(answer, "products", narrowed)

  return (
    <AssetPanelShell
      toolbar={
        <RecordToolbar
          placeholder="Search products"
          query={query}
          onQueryChange={setQuery}
          records={products}
          readers={PRODUCT_READERS}
          filters={filters}
          onFiltersChange={setFilters}
          view={{
            value: view,
            onChange: setView,
            orderingOptions: RECENT_ORDERS,
            defaults: listView("updated"),
            builtinColumnChips: detailsColumn("Project"),
          }}
        />
      }
    >
      <RecordsSection
        shown={filtered.length}
        total={products.length}
        scope={narrowing.label}
        answered={moduleAnswered(answer)}
        actions={
          <>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/commercial">
                Open in Price Engine
                <ArrowSquareOut className="h-3.5 w-3.5" />
              </Link>
            </Button>
            {writes.create && (
              <Button size="sm" disabled={!answer.ready || saving || !pickers.readyFor(PRODUCT_FORM)} onClick={() => setEditing({ schema: PRODUCT_FORM, values: narrowing.projectId === undefined ? {} : { projectId: narrowing.projectId }, record: null })}>
                <Plus className="h-4 w-4" weight="bold" />
                New product
              </Button>
            )}
          </>
        }
      >
        <div className="overflow-x-auto">
          <Table className={cn("min-w-[960px]", densityClass(view))} data-testid="products-on-api">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Container type</TableHead>
                <TableHead>Waste fraction</TableHead>
                <TableHead>VAT</TableHead>
                <TableHead>Invoice code</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-16" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <EmptyRow colSpan={8} message={empty.message} hint={empty.hint} narrowed={narrowed} />
              ) : (
                pageRows.map((product) => (
                  <TableRow key={product.id} {...rowOpens(writes.edit && !saving && pickers.readyFor(PRODUCT_FORM) ? () => editProduct(product) : undefined)}>
                    <TableCell className="min-w-[220px]">
                      <p className="text-sm font-medium text-foreground">{product.name}</p>
                      {view.showDescription && <p className="text-xs text-muted-foreground">{product.facts.Project ?? <Parts value={product.context} />}</p>}
                    </TableCell>
                    <TableCell>
                      {product.facts.Type ?? "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{product.facts["Container type"] ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{product.facts["Waste fraction"] ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{product.submittedValues?.vatPercent === undefined ? "Not set" : `${product.submittedValues.vatPercent}%`}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{product.facts["Invoice code"] ?? "—"}</TableCell>
                    <TableCell>
                      <StatusBadge tone={recordStatusTone(product.status)} className="rounded-full px-2 py-0.5 text-xs font-medium">
                        {product.status}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {writes.edit && (
                        <Button variant="ghost" size="icon" className="h-8 w-8" disabled={saving || !pickers.readyFor(PRODUCT_FORM)} onClick={() => editProduct(product)} aria-label={`Edit ${product.name}`}>
                          <PencilSimple className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <TablePagination page={page} pageCount={pageCount} totalCount={totalCount} onPageChange={setPage} answered={moduleAnswered(answer)} />
      </RecordsSection>
      {editing !== null && (
        <BusinessRecordFormDialog schema={editing.schema} open onOpenChange={(isOpen) => !isOpen && setEditing(null)} onSubmit={save} relationOptions={(field, values) => pickers.options(field, values, undefined, editing.values)} initialValueOverrides={editing.values} />
      )}
    </AssetPanelShell>
  )
}

const LIST_READERS: FilterValueReaders = { statuses: (record) => singleFilterValue(record.status) }

/** Apply index over one list on the Pilot (#291 C8): each line named by its row — the product and its conditions — from today on the list's project's clock, and the rows and the products read again once it lands. */
function ApplyListIndex({ list, onClose }: { list: BusinessRecord; onClose: () => void }) {
  const client = useApiClient()
  const { refreshModule } = useBusinessRecordStore()
  const state = useServerModuleState(PRICE_ROWS_MODULE.workspaceId, PRICE_ROWS_MODULE.moduleId)
  const rowOf = useRecordsByServerId(PRICE_ROWS_MODULE)
  const productName = useServerNames(PRODUCTS_MODULE)
  const projectOf = useProjectRecords()
  const project = projectOf(list.projectIds?.[0])
  const serverId = state?.serverIds.get(list.id)
  return (
    <ApplyIndexDialog
      title={`Apply index to ${list.name}`}
      defaultDay={dayIn(new Date(), project === undefined ? undefined : typed(project, "timezone"))}
      currencyOf={() => String(list.submittedValues?.currency ?? (project === undefined ? undefined : typed(project, "currency")) ?? "")}
      nameOf={(line) => {
        const row = rowOf(line.id)
        return row === undefined ? productName(line.productId) : `${row.context}: ${partsOf(row.name).join(", ")}`
      }}
      send={(index, dryRun) => {
        if (client === null || serverId === undefined) return Promise.reject(new Error("The price list is not read from the API yet"))
        return indexPriceList(client, serverId, { label: index.label, basisPoints: index.basisPoints, appliedFrom: index.appliedFrom, dryRun })
      }}
      onApplied={() => {
        void refreshModule(PRICE_ROWS_MODULE.workspaceId, PRICE_ROWS_MODULE.moduleId)
        void refreshModule(PRODUCTS_MODULE.workspaceId, PRODUCTS_MODULE.moduleId)
        onClose()
      }}
      onClose={onClose}
    />
  )
}

/** Settings › Commercial › Price lists: the lists the API holds, read from the price rows' module. */
export function PriceListsPane() {
  const { upsertRecord } = useBusinessRecordStore()
  const pickers = useCommercialPickers()
  const answer = useModuleRecords(PRICE_ROWS_MODULE.workspaceId, PRICE_ROWS_MODULE.moduleId)
  // The lists and their rows are `commercial.price-rows`: a role reading them makes, edits and indexes none.
  const writes = writesOn(useGrants(), "commercial.price-rows")
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<BusinessFilters>(emptyBusinessFilters)
  const [view, setView] = useState<BusinessViewOptions>(() => listView("updated"))
  const [editing, setEditing] = useState<Editing | null>(null)
  const editList = (list: BusinessRecord) => setEditing({ schema: priceListEditForm(list), values: formValuesOf(PRICE_LIST_FORM, list), record: list })
  const [indexing, setIndexing] = useState<BusinessRecord | null>(null)
  const [saving, setSaving] = useState(false)
  const projectOf = useProjectRecords()
  // The statuses are the adapter's, read on each project's day.
  const day = dayIn(new Date(), undefined)

  // The lists listed: the sidebar switcher's project's once it has chosen one (insight-4); a new list starts in it, in its currency.
  const narrowing = useProjectNarrowing()
  const lists = narrowing.narrow(answer.records.filter(isPriceListRecord))
  const currencyOfProject = (projectId: string) => {
    const picked = projectOf(projectId)
    return picked === undefined ? undefined : typed(picked, "currency")
  }
  const usage = useMemo(() => {
    const counts = new Map<string, number>()
    for (const row of answer.records.filter(isPriceRowRecord)) {
      const listId = row.submittedValues?.priceListId
      if (typeof listId === "string") counts.set(listId, (counts.get(listId) ?? 0) + 1)
    }
    return counts
  }, [answer.records])

  const filtered = sortByView(
    lists
      .filter((list) => [list.name, list.facts.Code, list.description].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
      .filter((list) => matchesBusinessFilters(list, filters, LIST_READERS)),
    view,
    (list) => list.name,
    () => "",
  )
  const { page, setPage, pageCount, pageRows, totalCount } = useTablePagination(filtered)

  const save = (values: BusinessFormValues) => {
    if (saving || editing === null) return
    const record = editing.record === null ? createPriceListRecord(values, { now: Date.now(), day }) : updatePriceListRecord(editing.record, values, day)
    setSaving(true)
    whenSaved(
      upsertRecord(PRICE_ROWS_MODULE.workspaceId, PRICE_ROWS_MODULE.moduleId, record),
      () => {
        setEditing(null)
        toast.success(editing.record === null ? "Price list created" : "Price list updated", { description: `${record.name} ${editing.record === null ? "takes rows from Add price in Price Engine" : "was updated"}.` })
      },
      () => setSaving(false),
    )
  }

  const narrowed = lists.length > 0
  const empty = emptyMessageOf(answer, "price lists", narrowed)

  return (
    <AssetPanelShell
      toolbar={
        <RecordToolbar
          placeholder="Search price lists"
          query={query}
          onQueryChange={setQuery}
          records={lists}
          readers={LIST_READERS}
          filters={filters}
          onFiltersChange={setFilters}
          view={{
            value: view,
            onChange: setView,
            orderingOptions: RECENT_ORDERS,
            defaults: listView("updated"),
            builtinColumnChips: detailsColumn("Notes"),
          }}
        />
      }
    >
      <RecordsSection
        shown={filtered.length}
        total={lists.length}
        scope={narrowing.label}
        answered={moduleAnswered(answer)}
        actions={
          writes.create && (
            <Button size="sm" disabled={!answer.ready || saving || !pickers.readyFor(PRICE_LIST_FORM)} onClick={() => setEditing({ schema: PRICE_LIST_FORM, values: narrowing.projectId === undefined ? {} : { projectId: narrowing.projectId, ...priceListFills("projectId", { projectId: narrowing.projectId }, currencyOfProject) }, record: null })}>
              <Plus className="h-4 w-4" weight="bold" />
              New price list
            </Button>
          )
        }
      >
        <div className="overflow-x-auto">
          <Table className={cn("min-w-[880px]", densityClass(view))} data-testid="price-lists">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Name</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Currency</TableHead>
                <TableHead>Default</TableHead>
                <TableHead>Rows</TableHead>
                <TableHead>Period</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <EmptyRow colSpan={8} message={empty.message} hint={empty.hint} narrowed={narrowed} />
              ) : (
                pageRows.map((list) => {
                  const values = list.submittedValues ?? {}
                  return (
                    <TableRow key={list.id} {...rowOpens(writes.edit && !saving ? () => editList(list) : undefined)}>
                      <TableCell className="min-w-[200px]">
                        <p className="text-sm font-medium text-foreground">{list.name}</p>
                        {view.showDescription && <p className="line-clamp-1 text-xs text-muted-foreground">{list.description || "No notes"}</p>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{String(values.code ?? "—")}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{String(values.currency || "The project's")}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{values.isDefault === true ? "Default" : "—"}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{usage.get(list.id) ?? 0}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{`${String(values.validFrom ?? "—")} – ${typeof values.validTo === "string" && values.validTo !== "" ? values.validTo : "open"}`}</TableCell>
                      <TableCell>
                        <StatusBadge tone={recordStatusTone(list.status)} className="rounded-full px-2 py-0.5 text-xs font-medium">
                          {list.status}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {/* An ended list has no price to index: the bulk index is offered while it runs or before it starts, as a price's own is (#281). */}
                        {writes.create && list.status !== "Expired" && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" disabled={saving || !answer.ready} onClick={() => setIndexing(list)} aria-label={`Apply index to ${list.name}`} title="Apply index">
                            <Percent className="h-4 w-4" />
                          </Button>
                        )}
                        {writes.edit && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" disabled={saving} onClick={() => editList(list)} aria-label={`Edit ${list.name}`}>
                            <PencilSimple className="h-4 w-4" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
        <TablePagination page={page} pageCount={pageCount} totalCount={totalCount} onPageChange={setPage} answered={moduleAnswered(answer)} />
      </RecordsSection>
      {editing !== null && (
        <BusinessRecordFormDialog
          schema={editing.schema}
          open
          onOpenChange={(isOpen) => !isOpen && setEditing(null)}
          onSubmit={save}
          relationOptions={(field, values) => pickers.options(field, values, undefined, editing.values)}
          initialValueOverrides={editing.values}
          fills={editing.record === null ? (fieldId, values) => priceListFills(fieldId, values, (projectId) => { const picked = projectOf(projectId); return picked === undefined ? undefined : typed(picked, "currency") }) : undefined}
        />
      )}
      {indexing !== null && <ApplyListIndex list={indexing} onClose={() => setIndexing(null)} />}
    </AssetPanelShell>
  )
}
