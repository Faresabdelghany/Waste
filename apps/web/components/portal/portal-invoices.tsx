"use client"

// /portal/invoices (#383): the invoices and credit notes the signed-in
// Customer is the payer of, newest first, each saved as the file the office
// sends. Its lines and how to pay it are in the document.
import { useState } from "react"
import { DownloadSimple } from "@phosphor-icons/react/dist/ssr"
import type { PortalInvoice } from "@waste/contracts/portal"
import { toast } from "sonner"

import { useApiClient } from "@/components/platform/api-session-store"
import { PortalAnswer } from "@/components/portal/portal-shell"
import { usePortalRead } from "@/components/portal/use-portal-read"
import { Button } from "@/components/ui/button"
import { StatusBadge } from "@/components/ui/status-badge"
import { getFile, listAll } from "@/lib/api/client"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import { formatMinor } from "@/lib/commercial/money"
import { downloadBlob } from "@/lib/data/csv"
import { invoiceLine, invoiceStanding } from "@/lib/portal/words"

export function PortalInvoices() {
  const read = usePortalRead("invoices", (client) => listAll<PortalInvoice>(client, "/portal/invoices"))
  return (
    <section className="space-y-3">
      <h1 className="text-base font-semibold">Your invoices</h1>
      <PortalAnswer read={read} reading="Reading your invoices…">
        {(invoices) =>
          invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">You have no invoices yet.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {invoices.map((invoice) => (
                <InvoiceRow key={invoice.id} invoice={invoice} />
              ))}
            </ul>
          )
        }
      </PortalAnswer>
    </section>
  )
}

function InvoiceRow({ invoice }: { invoice: PortalInvoice }) {
  const client = useApiClient()
  const [saving, setSaving] = useState(false)
  const standing = invoiceStanding(invoice)

  const save = async () => {
    if (client === null || saving) return
    setSaving(true)
    try {
      const file = await getFile(client, `/portal/invoices/${invoice.id}/document`, "application/pdf")
      downloadBlob(file.fileName ?? `${invoice.label}.pdf`, new Blob([file.bytes], { type: file.contentType ?? "application/pdf" }))
    } catch (error) {
      toast.error("The document could not be read", { description: problemSentence(problemOfError(error)) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{invoice.label}</p>
        <p className="text-sm text-muted-foreground">{invoiceLine(invoice)}</p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm font-medium tabular-nums">{formatMinor(invoice.grossMinor, invoice.currency)}</p>
        <StatusBadge tone={standing.tone}>{standing.word}</StatusBadge>
      </div>
      <Button variant="ghost" size="icon" disabled={saving} aria-label={`Download ${invoice.label}`} onClick={() => void save()}>
        <DownloadSimple aria-hidden />
      </Button>
    </li>
  )
}
