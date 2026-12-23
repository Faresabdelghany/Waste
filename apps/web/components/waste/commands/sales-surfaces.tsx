"use client"
// Customers › Sales on the Pilot (M9 of #293, #397). The module's primary is
// New lead and New quotation, each its own dialog, the write through the
// store. A lead's details offer the commands its status moves it by
// (Qualify, Lose with why, Reopen), its correction while it is not won, Record
// activity, New quotation while it is still worked, its activities read from
// the API and its quotations as the module holds them. A quotation's details
// list its lines — each line's frozen price, or why the engine gave none, and
// what it matched, with Explain price asking the price list's resolve read the
// line's own question — and its totals; a draft offers its terms' edit and its
// lines' editor, and each status the commands it moves by: Send (a template
// optional), Accept, Declined and Withdraw. An acceptance says what it made,
// and the customers, the agreements and the module are read again. The API's
// refusal is the store's toast in its own words. The forms and readings are
// lib/data/sales.ts'; the adapters lib/api/records/sales.ts'.
import { useState } from "react"
import { Plus, Trash } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { BusinessRecordFormDialog, type FieldNotice } from "@/components/platform/business-record-form-dialog"
import { savedRow, useBusinessRecordStore, useModuleRecords, useServerModuleState, whenSaved } from "@/components/platform/business-record-store"
import type { PrimarySurfaceProps, RowSurfaceProps } from "@/components/platform/surface-props"
import { useCommandRunner, useModuleReady, useOpenRecord, useProjectRecords, useProjectTimezone, useRelationPickers, useRowHistory } from "@/components/platform/use-command-support"
import { useGrants } from "@/components/platform/use-grants"
import { useReport } from "@/components/platform/use-report"
import { CreateSurface } from "@/components/waste/commands/create-surface"
import { ExplainPrice } from "@/components/waste/commands/pricing-surfaces"
import { ReadRows } from "@/components/waste/commands/read-rows"
import { waitingSentence } from "@/lib/api/read-state"
import { activeTemplates } from "@/lib/api/records/messages"
import { acceptQuotation, DECLINE_QUOTATION, leadActivities, LOSE_LEAD, recordLeadActivity, SEND_QUOTATION, SET_LINES, WITHDRAW_QUOTATION } from "@/lib/api/records/sales"
import { formatMinor } from "@/lib/commercial/money"
import { AGREEMENTS_MODULE, subscriptionProductOptions } from "@/lib/data/agreements"
import type { BusinessFormOption, BusinessFormSchema, BusinessFormValues } from "@/lib/data/business-form-types"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { isPriceListRecord, PRICE_ROWS_MODULE, PRODUCTS_MODULE } from "@/lib/data/commercial"
import { ORGANISATION_MODULE } from "@/lib/data/containers"
import { recordsForProject } from "@/lib/data/project-scope"
import { duplicateNameNotice } from "@/lib/data/duplicate-names"
import { workspaceHref } from "@/lib/data/workspace-href"
import { isSoftDeleted } from "@/lib/prototype/record-visibility"
import { CONTACTS_MODULE, PROPERTIES_MODULE, SHARED_POINTS_MODULE } from "@/lib/data/properties"
import {
  ACCEPT_FORM,
  acceptedSentence,
  ACTIVITY_FORM,
  activityKindLabel,
  BLANK_LINE,
  createLeadRecord,
  createQuotationRecord,
  CURRENCY_KEY,
  DECLINE_FORM,
  DEFAULT_LIST,
  draftOf,
  isLeadRecord,
  isQuotationRecord,
  LEAD_EDIT_FORM,
  LEAD_FORM,
  leadCommandsOffered,
  leadEditable,
  leadEditValues,
  leadQuotable,
  linePriceText,
  linesOf,
  linesRefusal,
  LOSE_FORM,
  matchedText,
  quotableLeads,
  quotationCommandsOffered,
  quotationDraft,
  quotationEditForm,
  quotationEditValues,
  quotationForm,
  SALES_MODULE,
  sendForm,
  totalsOf,
  WITHDRAW_FORM,
  type LineDraft,
  type RecordedLine,
} from "@/lib/data/sales"
import { shownOn } from "@/lib/format/clock"
import { mayOn } from "@/lib/modules/grants"
import type { LeadActivity } from "@waste/contracts/sales"

const { workspaceId, moduleId } = SALES_MODULE

const projectOf = (record: BusinessRecord): string | undefined => record.projectIds?.[0]

/** The price lists of a project, in its currency where the organisation says it: what a quotation in it may be priced under. */
function useProjectLists(): (projectId: string | undefined) => BusinessFormOption[] {
  const lists = useModuleRecords(PRICE_ROWS_MODULE.workspaceId, PRICE_ROWS_MODULE.moduleId)
  const projectRecord = useProjectRecords()
  return (projectId) => {
    if (projectId === undefined) return []
    const currency = projectRecord(projectId)?.submittedValues?.currency
    return lists.records
      .filter((record) => isPriceListRecord(record) && (record.projectIds ?? []).includes(projectId) && (typeof currency !== "string" || record.submittedValues?.currency === currency))
      .map((record) => ({ value: record.id, label: record.status === "Active" ? record.name : `${record.name} · ${record.status}` }))
  }
}

/** New quotation, for any lead still worked or for one lead (its details' own), the lead picked and its project's lists offered. */
function NewQuotation({ label, lead }: { label: string; lead?: BusinessRecord }) {
  const sales = useModuleRecords(workspaceId, moduleId)
  const listsOf = useProjectLists()
  const { upsertRecord } = useBusinessRecordStore()
  const openRecord = useOpenRecord(moduleId)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const leads = lead === undefined ? quotableLeads(sales.records) : [lead]
  const schema = quotationForm({
    leads: leads.map((row) => ({ value: row.id, label: row.name })),
    listsByLead: Object.fromEntries(leads.map((row) => [row.id, [{ value: DEFAULT_LIST, label: "The project's default list" }, ...listsOf(projectOf(row))]])),
  })

  const submit = (values: BusinessFormValues) => {
    if (saving) return
    const picked = leads.find((row) => row.id === values.leadId)
    const record = createQuotationRecord(values, picked, Date.now())
    setSaving(true)
    whenSaved(
      upsertRecord(workspaceId, moduleId, record),
      (saved) => {
        setOpen(false)
        openRecord(record.id)
        toast.success("Quotation drafted", { description: `${savedRow(saved, record).name}: add its lines in its details.` })
      },
      () => setSaving(false),
    )
  }

  return (
    <>
      <Button size="sm" variant="outline" disabled={!sales.ready || leads.length === 0} onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" weight="bold" />
        {label}
      </Button>
      {open && (
        <BusinessRecordFormDialog
          schema={schema}
          open
          onOpenChange={setOpen}
          onSubmit={submit}
          relationOptions={(field) => field.options ?? []}
          initialValueOverrides={lead === undefined ? undefined : { leadId: lead.id }}
          submitting={saving}
        />
      )}
    </>
  )
}

/**
 * A lead's name another lead of the project already carries (the feature
 * round's duplicate-name notice): said under the name with a link to that
 * lead, never refused. `except` is the lead being edited, `projectId` its
 * project where the form asks none.
 */
function useLeadNameNotices(schema: BusinessFormSchema, { except, projectId }: { except?: string; projectId?: string } = {}): (values: BusinessFormValues) => Record<string, FieldNotice> {
  const sales = useModuleRecords(workspaceId, moduleId)
  const { addressIdOf } = useBusinessRecordStore()
  return (values) => {
    const namesake = duplicateNameNotice(schema, values, sales.records, { except: [except], hidden: isSoftDeleted, onApi: true, projectId })
    if (namesake === undefined) return {}
    return { [namesake.fieldId]: { text: namesake.text, href: workspaceHref(SALES_MODULE, addressIdOf(workspaceId, moduleId, namesake.recordId)), linkLabel: "Open it in a new tab" } }
  }
}

/** The module's primary: New lead, and New quotation for a lead still worked. */
export function SalesPrimarySurface({ label }: PrimarySurfaceProps) {
  const grants = useGrants()
  const leadNameNotices = useLeadNameNotices(LEAD_FORM)
  return (
    <div className="flex items-center gap-2">
      {mayOn(grants, "customers.sales", "create") && <NewQuotation label="New quotation" />}
      <CreateSurface
        label={label}
        module={SALES_MODULE}
        schema={LEAD_FORM}
        fieldNotices={leadNameNotices}
        make={createLeadRecord}
        created={(record) => ({ title: "Lead recorded", description: `${record.name} is open: qualify it, record what is said, and quote it.` })}
      />
    </div>
  )
}

/** A lead's or a quotation's details, by its kind. */
export function SalesRowSurface({ record }: RowSurfaceProps) {
  if (isLeadRecord(record)) return <LeadSurface record={record} />
  if (isQuotationRecord(record)) return <QuotationSurface record={record} />
  return null
}

function activityLine(activity: LeadActivity, timezone: string | undefined): string {
  return `${shownOn(activity.occurredAt, timezone)} · ${activityKindLabel(activity.kind)} · ${activity.summary}`
}

function LeadSurface({ record }: RowSurfaceProps) {
  const grants = useGrants()
  const edits = mayOn(grants, "customers.sales", "edit")
  const creates = mayOn(grants, "customers.sales", "create")
  const moduleReady = useModuleReady(SALES_MODULE)
  const sales = useModuleRecords(workspaceId, moduleId)
  const pickers = useRelationPickers()
  const { upsertRecord, sendAction } = useBusinessRecordStore()
  const { busy, version, run, save } = useCommandRunner(SALES_MODULE, record.id)
  const [recorded, setRecorded] = useState(0)
  const [acting, setActing] = useState(false)
  const [open, setOpen] = useState<"lose" | "edit" | "activity" | null>(null)
  const timezone = useProjectTimezone(projectOf(record))
  const leadNameNotices = useLeadNameNotices(LEAD_EDIT_FORM, { except: record.id, projectId: projectOf(record) })
  const activities = useRowHistory(workspaceId, moduleId, record, `${version}|${recorded}`, leadActivities)
  const quotations = sales.records.filter((row) => isQuotationRecord(row) && row.submittedValues?.leadId === record.id)
  const offers = edits ? leadCommandsOffered(record) : []
  const disabled = !moduleReady || busy || acting

  const correct = (values: BusinessFormValues) =>
    save(upsertRecord(workspaceId, moduleId, { ...record, submittedValues: { ...record.submittedValues, ...values } }), (saved) => {
      if (saved === undefined) return
      setOpen(null)
      toast.success("Lead saved", { description: savedRow(saved, record).name })
    })

  const recordActivity = (values: BusinessFormValues) => {
    if (acting) return
    setActing(true)
    void recordLeadActivity(sendAction, record.id, values).then((outcome) => {
      setActing(false)
      if (outcome.kind !== "done") return
      setOpen(null)
      setRecorded((current) => current + 1)
      toast.success("Activity recorded", { description: record.name })
    })
  }

  return (
    <section className="space-y-4" data-testid="lead-commands">
      <h3 className="text-sm font-semibold">Lead</h3>
      {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence("leads", "their commands follow")}</p>}
      <div className="flex flex-wrap gap-2">
        {offers.map((offer) => (
          <Button key={offer.command} variant="outline" size="sm" disabled={disabled} onClick={() => (offer.asks ? setOpen("lose") : run(offer.command, undefined, () => toast.success(offer.done, { description: record.name })))}>
            {offer.label}
          </Button>
        ))}
        {edits && leadEditable(record) && (
          <Button variant="ghost" size="sm" disabled={disabled || !pickers.readyFor(LEAD_EDIT_FORM)} onClick={() => setOpen("edit")}>
            Edit
          </Button>
        )}
        {edits && (
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setOpen("activity")}>
            Record activity
          </Button>
        )}
        {creates && leadQuotable(record) && <NewQuotation label="New quotation" lead={record} />}
      </div>
      <div className="space-y-2">
        <h4 className="text-xs font-medium text-muted-foreground">Activities</h4>
        <ReadRows read={activities} label="Reading the activities…" empty="Nothing recorded yet." testId="lead-activities" line={(activity) => activityLine(activity, timezone)} />
      </div>
      <div className="space-y-2">
        <h4 className="text-xs font-medium text-muted-foreground">Quotations</h4>
        {quotations.length === 0 ? (
          <p className="text-sm text-muted-foreground">No quotation yet.</p>
        ) : (
          <ol className="divide-y divide-border/60 border-y border-border/60 text-sm" data-testid="lead-quotations">
            {quotations.map((row) => (
              <li key={row.id} className="py-2">
                {row.name} · {row.context} · {row.value}
              </li>
            ))}
          </ol>
        )}
      </div>
      {open === "lose" && (
        <BusinessRecordFormDialog
          schema={LOSE_FORM}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={(values) =>
            run(LOSE_LEAD, values, () => {
              setOpen(null)
              toast.success("Lead lost", { description: record.name })
            })
          }
          relationOptions={() => []}
          submitting={busy}
        />
      )}
      {open === "edit" && (
        <BusinessRecordFormDialog
          schema={LEAD_EDIT_FORM}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={correct}
          relationOptions={(field, values) => pickers.options(field, values, projectOf(record), leadEditValues(record))}
          initialValueOverrides={leadEditValues(record)}
          submitting={busy}
          fieldNotices={leadNameNotices}
        />
      )}
      {open === "activity" && <BusinessRecordFormDialog schema={ACTIVITY_FORM} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={recordActivity} relationOptions={() => []} submitting={acting} />}
    </section>
  )
}

/** A line's question for Explain price: the list, the product, the day and the area it was priced on, and the prospect's kind. */
function lineQuestion(line: RecordedLine, lead: BusinessRecord | undefined): BusinessFormValues {
  const kind = lead?.submittedValues?.kind
  const customerId = lead?.submittedValues?.customerId
  return {
    ...(line.priceListId === null ? {} : { priceListId: line.priceListId }),
    productId: line.productId,
    on: line.pricedOn,
    ...(line.planningAreaId === null ? {} : { planningAreaId: line.planningAreaId }),
    ...(typeof kind === "string" && kind !== "" ? { customerKind: kind } : {}),
    ...(typeof customerId === "string" && customerId !== "" ? { customerId } : {}),
    quantity: String(line.quantity),
  }
}

function QuotationSurface({ record }: RowSurfaceProps) {
  const grants = useGrants()
  const edits = mayOn(grants, "customers.sales", "edit")
  const explains = mayOn(grants, "commercial.price-rows", "view")
  const moduleReady = useModuleReady(SALES_MODULE)
  const sales = useModuleRecords(workspaceId, moduleId)
  const pickers = useRelationPickers()
  const listsOf = useProjectLists()
  const { upsertRecord, sendAction, refreshModule } = useBusinessRecordStore()
  const { busy, run, save } = useCommandRunner(SALES_MODULE, record.id)
  const [accepting, setAccepting] = useState(false)
  const [open, setOpen] = useState<"edit" | "lines" | "send" | "accept" | "decline" | "withdraw" | null>(null)
  const templates = useReport(open === "send" ? "message-templates:active" : null, activeTemplates)
  const projectId = projectOf(record)
  // A template is a project's: the quotation's project's alone are offered, by the server's id the client reads them under.
  const projectServerId = useServerModuleState(ORGANISATION_MODULE.workspaceId, ORGANISATION_MODULE.moduleId)?.serverIds.get(projectId ?? "")
  const currency = typeof record.submittedValues?.[CURRENCY_KEY] === "string" ? (record.submittedValues[CURRENCY_KEY] as string) : ""
  const lines = linesOf(record)
  const totals = totalsOf(record)
  const lead = sales.records.find((row) => row.id === record.submittedValues?.leadId)
  const draft = quotationDraft(record)
  const offers = edits ? quotationCommandsOffered(record) : []
  const disabled = !moduleReady || busy || accepting

  const done = (title: string) => () => {
    setOpen(null)
    toast.success(title, { description: record.name })
  }

  const correct = (values: BusinessFormValues) =>
    save(upsertRecord(workspaceId, moduleId, { ...record, submittedValues: { ...record.submittedValues, ...values } }), (saved) => {
      if (saved === undefined) return
      setOpen(null)
      toast.success("Quotation saved", { description: savedRow(saved, record).name })
    })

  const accept = (values: BusinessFormValues) => {
    if (accepting) return
    setAccepting(true)
    void acceptQuotation(sendAction, record.id, values).then((outcome) => {
      setAccepting(false)
      if (outcome.kind !== "done") return
      setOpen(null)
      const made = outcome.answer
      // The acceptance wrote the customer, the agreement and its subscriptions, won the lead and accepted the quotation: each module is read again.
      void refreshModule(workspaceId, moduleId)
      void refreshModule(AGREEMENTS_MODULE.workspaceId, AGREEMENTS_MODULE.moduleId)
      void refreshModule(CONTACTS_MODULE.workspaceId, CONTACTS_MODULE.moduleId)
      toast.success("Quotation accepted", {
        description: acceptedSentence({ customerCreated: made.customerCreated, customerName: made.customer.name, agreementNumber: made.agreement.number, subscriptions: made.subscriptions.length }),
      })
    })
  }

  return (
    <section className="space-y-4" data-testid="quotation-commands">
      <h3 className="text-sm font-semibold">Quotation</h3>
      {!moduleReady && <p className="text-sm text-muted-foreground">{waitingSentence("quotations", "their commands follow")}</p>}
      <div className="flex flex-wrap gap-2">
        {offers.map((offer) => (
          <Button key={offer.command} variant={offer.command === "accept" || offer.command === "send" ? "default" : "outline"} size="sm" disabled={disabled} onClick={() => setOpen(offer.command)}>
            {offer.label}
          </Button>
        ))}
        {edits && draft && (
          <>
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setOpen("edit")}>
              Edit
            </Button>
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setOpen("lines")}>
              Edit lines
            </Button>
          </>
        )}
      </div>
      <div className="space-y-2">
        <h4 className="text-xs font-medium text-muted-foreground">Lines</h4>
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">{draft ? "No lines yet: add the products and the places they are delivered at." : "No lines."}</p>
        ) : (
          <ol className="divide-y divide-border/60 border-y border-border/60 text-sm" data-testid="quotation-lines">
            {lines.map((line) => (
              <li key={line.position} className="space-y-1 py-2" data-blocked={line.blockReason !== null}>
                <div className="font-medium">
                  {line.position}. {line.product} at {line.place}
                </div>
                <div className={line.unitPriceMinor === null ? "text-destructive" : ""}>{linePriceText(line, currency)}</div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>
                    Priced on {line.pricedOn} · {matchedText(line)}
                  </span>
                  {explains && line.priceListId !== null && <ExplainPrice initial={lineQuestion(line, lead)} />}
                </div>
                {line.note !== null && <div className="text-xs text-muted-foreground">{line.note}</div>}
              </li>
            ))}
          </ol>
        )}
        {totals !== null && currency !== "" && (
          <p className="text-sm" data-testid="quotation-totals">
            Net {formatMinor(totals.netMinor, currency)} · VAT {formatMinor(totals.vatMinor, currency)} · <span className="font-medium">Gross {formatMinor(totals.grossMinor, currency)}</span>
          </p>
        )}
      </div>
      {open === "edit" && (
        <BusinessRecordFormDialog
          schema={quotationEditForm(listsOf(projectId))}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={correct}
          relationOptions={(field) => field.options ?? []}
          initialValueOverrides={quotationEditValues(record)}
          submitting={busy}
        />
      )}
      {open === "lines" && <LinesEditor record={record} busy={busy} onClose={() => setOpen(null)} onSave={(drafts) => run(SET_LINES, { lines: drafts }, done("Lines saved and priced"))} />}
      {open === "send" && (
        <BusinessRecordFormDialog
          schema={sendForm((templates.report ?? []).filter((template) => template.projectId === projectServerId).map((template) => ({ value: template.id, label: template.name })))}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={(values) => run(SEND_QUOTATION, values, done("Quotation sent"))}
          relationOptions={() => []}
          submitting={busy}
        />
      )}
      {open === "accept" && (
        <BusinessRecordFormDialog
          schema={ACCEPT_FORM}
          open
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
          onSubmit={accept}
          relationOptions={(field, values) => pickers.options(field, values, projectId, {})}
          submitting={accepting}
        />
      )}
      {open === "decline" && (
        <BusinessRecordFormDialog schema={DECLINE_FORM} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={(values) => run(DECLINE_QUOTATION, values, done("Quotation recorded declined"))} relationOptions={() => []} submitting={busy} />
      )}
      {open === "withdraw" && (
        <BusinessRecordFormDialog schema={WITHDRAW_FORM} open onOpenChange={(isOpen) => !isOpen && setOpen(null)} onSubmit={(values) => run(WITHDRAW_QUOTATION, values, done("Quotation withdrawn"))} relationOptions={() => []} submitting={busy} />
      )}
    </section>
  )
}

/** The editor's refusal as a person reads it, naming the line by its number: "Line 2: Pick the product". */
const lineRefusalText = ({ path, message }: { path: string; message: string }): string => {
  const index = /^lines\.(\d+)\./.exec(path)?.[1]
  return index === undefined ? message : `Line ${Number(index) + 1}: ${message}`
}

/** A place's pick in the editor: which kind it is and the row, one select for both, since a line is delivered at exactly one. */
const PROPERTY_PICK = "property|"
const POINT_PICK = "point|"

const placePickOf = (line: LineDraft): string => (line.propertyId !== "" ? `${PROPERTY_PICK}${line.propertyId}` : line.sharedCollectionPointId !== "" ? `${POINT_PICK}${line.sharedCollectionPointId}` : "")

function withPlace(line: LineDraft, pick: string): LineDraft {
  if (pick.startsWith(PROPERTY_PICK)) return { ...line, propertyId: pick.slice(PROPERTY_PICK.length), sharedCollectionPointId: "" }
  if (pick.startsWith(POINT_PICK)) return { ...line, propertyId: "", sharedCollectionPointId: pick.slice(POINT_PICK.length) }
  return { ...line, propertyId: "", sharedCollectionPointId: "" }
}

/**
 * A draft's lines, replaced whole on Save: each a product of the quotation's
 * project, how many, one place — a property or a shared collection point of
 * the project — and a note. Each is priced as it is written; the details show
 * the prices the API answered.
 */
function LinesEditor({ record, busy, onClose, onSave }: { record: BusinessRecord; busy: boolean; onClose: () => void; onSave: (drafts: LineDraft[]) => void }) {
  const projectId = projectOf(record)
  const products = useModuleRecords(PRODUCTS_MODULE.workspaceId, PRODUCTS_MODULE.moduleId)
  const properties = useModuleRecords(PROPERTIES_MODULE.workspaceId, PROPERTIES_MODULE.moduleId)
  const points = useModuleRecords(SHARED_POINTS_MODULE.workspaceId, SHARED_POINTS_MODULE.moduleId)
  const [drafts, setDrafts] = useState<LineDraft[]>(() => linesOf(record).map(draftOf))
  const productOptions = subscriptionProductOptions(products.records, { projectId: projectId ?? "" })
  const placeOptions: BusinessFormOption[] = [
    ...recordsForProject(properties.records, projectId).map((row) => ({ value: `${PROPERTY_PICK}${row.id}`, label: `Property · ${row.name}` })),
    ...recordsForProject(points.records, projectId).map((row) => ({ value: `${POINT_PICK}${row.id}`, label: `Shared point · ${row.name}` })),
  ]
  // A line read with a pick no row offers keeps it, by its id chip, as every picker here does.
  const named = (options: BusinessFormOption[], value: string) => (value === "" || options.some((option) => option.value === value) ? options : [...options, { value, label: value.replace(/^(property|point)\|/, "") }])
  const refusal = linesRefusal(drafts)
  const change = (index: number, next: LineDraft) => setDrafts((current) => current.map((line, at) => (at === index ? next : line)))

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-4xl" data-testid="quotation-lines-editor">
        <DialogHeader>
          <DialogTitle>Edit lines</DialogTitle>
          <DialogDescription>The lines are replaced whole, in this order, and each is priced by the Price Engine on the day service starts under the quotation&apos;s price list.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] overflow-auto rounded-lg border border-border/60">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead className="w-24">Quantity</TableHead>
                <TableHead>Property or shared point</TableHead>
                <TableHead>Note</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {drafts.map((line, index) => (
                <TableRow key={index}>
                  <TableCell>
                    <Select value={line.productId} onValueChange={(next) => change(index, { ...line, productId: next })}>
                      <SelectTrigger aria-label={`Line ${index + 1} product`}>
                        <SelectValue placeholder="Pick a product" />
                      </SelectTrigger>
                      <SelectContent>
                        {named(productOptions, line.productId).map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Input aria-label={`Line ${index + 1} quantity`} inputMode="numeric" value={line.quantity} onChange={(event) => change(index, { ...line, quantity: event.target.value })} />
                  </TableCell>
                  <TableCell>
                    <Select value={placePickOf(line)} onValueChange={(next) => change(index, withPlace(line, next))}>
                      <SelectTrigger aria-label={`Line ${index + 1} place`}>
                        <SelectValue placeholder="Pick where it is delivered" />
                      </SelectTrigger>
                      <SelectContent>
                        {named(placeOptions, placePickOf(line)).map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Input aria-label={`Line ${index + 1} note`} value={line.note} onChange={(event) => change(index, { ...line, note: event.target.value })} />
                  </TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" aria-label={`Remove line ${index + 1}`} onClick={() => setDrafts((current) => current.filter((_, at) => at !== index))}>
                      <Trash className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {drafts.length > 0 && refusal !== null && <p className="text-sm text-destructive">{lineRefusalText(refusal)}</p>}
        <DialogFooter className="sm:justify-between">
          <Button variant="outline" size="sm" onClick={() => setDrafts((current) => [...current, BLANK_LINE])}>
            <Plus className="h-4 w-4" weight="bold" />
            Add line
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={busy || refusal !== null} onClick={() => onSave(drafts)}>
              {busy ? "Pricing…" : "Save lines"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
