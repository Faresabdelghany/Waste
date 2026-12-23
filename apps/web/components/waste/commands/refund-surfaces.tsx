"use client"
// A customer's Refunds on the Pilot (#429): what each source of its credit
// holds to refund, a Refund per source, and the refunds paid back to it, each
// undone by Undo refund while no bank statement shows it paid out. Read and
// written through the client (lib/api/records/refunds.ts), never the store: a
// refund is read on its payer. The grant is `commercial.payments`; a role that
// does not read it sees no section. Recording a refund says the money went;
// it moves none.
import { useState } from "react"
import { toast } from "sonner"
import type { Refund, RefundableSource, RefundReason } from "@waste/contracts/refunds"
import { REFUND_REASONS } from "@waste/domain/finance/vocabulary"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useApiClient } from "@/components/platform/api-session-store"
import { useBusinessRecordStore } from "@/components/platform/business-record-store"
import { useGrants } from "@/components/platform/use-grants"
import type { RowSurfaceProps } from "@/components/platform/surface-props"
import { useRowHistory } from "@/components/platform/use-command-support"
import { ReadRows } from "@/components/waste/commands/read-rows"
import { useCommercialResolver } from "@/components/waste/commands/commercial-pickers"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import {
  blankRefundDraft,
  customerRefundable,
  customerRefunds,
  isRefundRefusal,
  recordRefund,
  REFUND_REASON_LABELS,
  REFUND_STATUS_LABELS,
  refundableLine,
  refundBodyOf,
  refundLine,
  refundUndoable,
  reverseRefund,
  type RefundDraft,
  type RefundRefusal,
} from "@/lib/api/records/refunds"
import { dayIn } from "@/lib/format/clock"
import { PAYMENTS_MODULE } from "@/lib/data/commercial"
import { CONTACTS_MODULE } from "@/lib/data/properties"
import { mayOn } from "@/lib/modules/grants"
import { typed } from "@/lib/records/fields"

const PAYMENTS = "commercial.payments"

export function CustomerRefundsSurface({ record }: RowSurfaceProps) {
  const grants = useGrants()
  const reads = mayOn(grants, PAYMENTS, "view")
  return reads ? <Refunds record={record} records={mayOn(grants, PAYMENTS, "create")} /> : null
}

function Refunds({ record, records }: RowSurfaceProps & { records: boolean }) {
  const client = useApiClient()
  const resolve = useCommercialResolver()
  const { refreshModule } = useBusinessRecordStore()
  const [version, setVersion] = useState(0)
  const sources = useRowHistory(CONTACTS_MODULE.workspaceId, CONTACTS_MODULE.moduleId, record, version, customerRefundable)
  const refunds = useRowHistory(CONTACTS_MODULE.workspaceId, CONTACTS_MODULE.moduleId, record, version, customerRefunds)
  const [drawing, setDrawing] = useState<{ source: RefundableSource; draft: RefundDraft; refusal: RefundRefusal | null } | null>(null)
  const [busy, setBusy] = useState(false)

  const todayOf = (source: RefundableSource): string => {
    const project = resolve.byServerId(source.projectId)
    return dayIn(new Date(), project === undefined ? undefined : typed(project, "timezone"))
  }
  const changed = () => {
    setVersion((count) => count + 1)
    // A refund drawn on a payment moves what the payment has left.
    void refreshModule(PAYMENTS_MODULE.workspaceId, PAYMENTS_MODULE.moduleId)
  }

  const submit = () => {
    if (drawing === null || client === null || busy) return
    const body = refundBodyOf(drawing.draft, drawing.source)
    if (isRefundRefusal(body)) {
      setDrawing({ ...drawing, refusal: body })
      return
    }
    setBusy(true)
    recordRefund(client, body)
      .then(
        (refund) => {
          setDrawing(null)
          changed()
          toast.success("Refund recorded", { description: `${refund.label}: quote it on the transfer, and the bank statement's line pays it out.` })
        },
        (error: unknown) => toast.error("The refund was not recorded", { description: problemSentence(problemOfError(error)) }),
      )
      .finally(() => setBusy(false))
  }

  const undo = (refund: Refund) => {
    if (client === null || busy) return
    setBusy(true)
    reverseRefund(client, refund.id)
      .then(
        () => {
          changed()
          toast.success("Refund undone", { description: `${refund.label} is reversed: its source holds the money again.` })
        },
        (error: unknown) => toast.error(`${refund.label} was not undone`, { description: problemSentence(problemOfError(error)) }),
      )
      .finally(() => setBusy(false))
  }

  const set = (patch: Partial<RefundDraft>) => drawing !== null && setDrawing({ ...drawing, draft: { ...drawing.draft, ...patch }, refusal: null })
  const said = (field: keyof RefundDraft) => (drawing?.refusal?.field === field ? <p className="text-xs text-destructive">{drawing.refusal.message}</p> : null)

  return (
    <section className="space-y-3" data-testid="customer-refunds">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Refunds</h3>
        <Button variant="ghost" size="sm" disabled={sources.rows === null && sources.problem === null} onClick={() => setVersion((count) => count + 1)}>
          Refresh
        </Button>
      </div>
      <div className="space-y-2">
        <h4 className="text-xs font-medium text-muted-foreground">Credit to refund</h4>
        <ReadRows
          read={sources}
          label="Reading the credit…"
          empty="No payment or credit note holds anything to refund."
          testId="customer-refundable"
          line={(source) => (
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>{refundableLine(source)}</span>
              {records && (
                <Button variant="outline" size="sm" disabled={busy || client === null} onClick={() => setDrawing({ source, draft: blankRefundDraft(source, todayOf(source)), refusal: null })}>
                  Refund
                </Button>
              )}
            </span>
          )}
        />
      </div>
      <div className="space-y-2">
        <h4 className="text-xs font-medium text-muted-foreground">Paid back</h4>
        <ReadRows
          read={refunds}
          label="Reading the refunds…"
          empty="Nothing has been refunded to this customer."
          testId="customer-refund-rows"
          line={(refund) => (
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {refundLine(refund)} · {REFUND_STATUS_LABELS[refund.status]}
              </span>
              {records && refundUndoable(refund) && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => undo(refund)}>
                  Undo refund
                </Button>
              )}
            </span>
          )}
        />
      </div>
      {drawing !== null && (
        <Dialog open onOpenChange={(open) => !open && !busy && setDrawing(null)}>
          <DialogContent className="sm:max-w-lg" data-testid="refund-dialog">
            <DialogHeader>
              <DialogTitle>Refund to {record.name}</DialogTitle>
              <DialogDescription>{refundableLine(drawing.source)}. Record the money once it has gone out: this records the refund and moves no money.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="refund-amount">Amount ({drawing.source.currency})</Label>
                <Input id="refund-amount" inputMode="decimal" value={drawing.draft.amount} onChange={(event) => set({ amount: event.target.value })} />
                {said("amount")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="refund-day">Paid out on</Label>
                <Input id="refund-day" type="date" min={drawing.source.on} value={drawing.draft.refundedOn} onChange={(event) => set({ refundedOn: event.target.value })} />
                {said("refundedOn")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="refund-reason">Reason</Label>
                <Select value={drawing.draft.reason} onValueChange={(reason) => set({ reason: reason as RefundReason })}>
                  <SelectTrigger id="refund-reason">
                    <SelectValue placeholder="Pick why" />
                  </SelectTrigger>
                  <SelectContent>
                    {REFUND_REASONS.map((reason) => (
                      <SelectItem key={reason} value={reason}>
                        {REFUND_REASON_LABELS[reason]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {said("reason")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="refund-payee">Paid to (optional)</Label>
                <Input id="refund-payee" value={drawing.draft.payeeName} onChange={(event) => set({ payeeName: event.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="refund-account">Account (optional)</Label>
                <Input id="refund-account" placeholder="DK5000400440116243 or 5470-0001234567" value={drawing.draft.payeeAccount} onChange={(event) => set({ payeeAccount: event.target.value })} />
                {said("payeeAccount")}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="refund-note">Note (optional)</Label>
                <Input id="refund-note" value={drawing.draft.note} onChange={(event) => set({ note: event.target.value })} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" disabled={busy} onClick={() => setDrawing(null)}>
                Cancel
              </Button>
              <Button disabled={busy} onClick={submit}>
                Record refund
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}
