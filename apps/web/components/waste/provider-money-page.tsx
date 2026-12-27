"use client"
// A Service Provider's own Prices & settlements page (its workspace's
// `/service-provider-workspace/settlements`): what it is paid per unit under
// its awards, and the settlements the company calculates and closes for it,
// with one settlement's lines and, once closed, its statement's PDF.
// Read-only: the company sets the prices and settles, so nothing here writes.
// Read through the client, never the record store (lib/api/provider-money-
// reads.ts); the API fences every row to the account's own provider, and the
// wording and order are lib/data/provider-money-page.ts'.
import { useEffect, useState } from "react"
import { toast } from "sonner"
import type { ServiceProviderPriceStanding } from "@waste/contracts/service-provider-prices"
import type { Settlement, SettlementStatement, SettlementWork } from "@waste/contracts/settlements"
import type { PeriodStanding } from "@waste/domain/periods"
import type { SettlementStatus } from "@waste/domain/finance/vocabulary"

import { PageTopBar, TableCard } from "@/components/page-layout"
import { Breadcrumbs } from "@/components/ui/breadcrumbs"
import { Button } from "@/components/ui/button"
import { Parts } from "@/components/ui/parts"
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApiClient } from "@/components/platform/api-session-store"
import { useGrants } from "@/components/platform/use-grants"
import type { ApiClient } from "@/lib/api/client"
import { problemOfError, problemSentence } from "@/lib/api/problem"
import { providerAwards, providerPriceStandings, providerSettlements, settlementWork } from "@/lib/api/provider-money-reads"
import { settlementStatementDocument, settlementStatements, statementLine } from "@/lib/api/records/provider-money"
import { formatMinor } from "@/lib/commercial/money"
import { downloadBlob } from "@/lib/data/csv"
import { mayOn } from "@/lib/modules/grants"
import {
  awardNames,
  feeLabel,
  feeOrigin,
  lineAmount,
  periodLabel,
  PRICE_GROUPS,
  pricesStanding,
  settlementStanding,
  settlementStatusLabel,
  settlementsLatestFirst,
  workLabel,
} from "@/lib/data/provider-money-page"

const STANDING_TONE: Record<PeriodStanding, StatusTone> = { "in-force": "success", upcoming: "info", ended: "neutral" }
const STANDING_LABEL: Record<PeriodStanding, string> = { "in-force": "In force", upcoming: "Upcoming", ended: "Ended" }
const SETTLEMENT_TONE: Record<SettlementStatus, StatusTone> = { open: "neutral", calculated: "info", closed: "success" }

/** A read of the page: its rows once answered, or the API's sentence for why not. */
type Read<T> = { rows: T | null; problem: string | null }
const READING = { rows: null, problem: null }

/** Reads once per client and key; a null client (signed out, or a read the role is not granted) asks nothing. */
function useRead<T>(client: ApiClient | null, key: string, load: (client: ApiClient) => Promise<T>): Read<T> {
  const [read, setRead] = useState<{ key: string } & Read<T>>({ key: "", ...READING })
  useEffect(() => {
    if (client === null) return
    let current = true
    load(client).then(
      (rows) => current && setRead({ key, rows, problem: null }),
      (error: unknown) => current && setRead({ key, rows: null, problem: problemSentence(problemOfError(error)) }),
    )
    return () => {
      current = false
    }
    // The load is a new function each render; the key says when it asks something new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, key])
  return read.key === key ? read : READING
}

function PricesCard({ prices, awards }: { prices: Read<ServiceProviderPriceStanding[]>; awards: ReadonlyMap<string, string> }) {
  if (prices.problem !== null) return <p className="text-sm text-destructive-foreground">{prices.problem}</p>
  if (prices.rows === null) return <p className="text-sm text-muted-foreground">Reading your prices…</p>
  const all = prices.rows
  const today = all[0]?.readOn
  return (
    <TableCard summary={`${all.length} service provider price${all.length === 1 ? "" : "s"}${today === undefined ? "" : `, read on ${today}, the project's day`}`} testId="provider-prices">
      {all.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">The company has set no price for your awards yet.</p>
      ) : (
        PRICE_GROUPS.map((group) => {
          const rows = pricesStanding(all, group.standing)
          return (
            <div key={group.standing} className="border-b border-border/60 last:border-b-0" data-testid={`prices-${group.standing}`}>
              <h3 className="px-4 pt-3 text-xs font-medium text-muted-foreground">{group.title}</h3>
              {rows.length === 0 ? (
                <p className="px-4 py-2 text-sm text-muted-foreground">{group.empty}</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead>Service area</TableHead>
                      <TableHead>Fee</TableHead>
                      <TableHead>Made by</TableHead>
                      <TableHead>Valid</TableHead>
                      <TableHead>Standing</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((price) => (
                      <TableRow key={price.id} data-standing={price.standing}>
                        <TableCell className="text-sm font-medium">{price.productName}</TableCell>
                        <TableCell className="text-sm">{awards.get(price.serviceAreaAssignmentId) ?? "—"}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm">{feeLabel(price)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{feeOrigin(price)}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm">{periodLabel(price.validFrom, price.validTo)}</TableCell>
                        <TableCell>
                          <StatusBadge tone={STANDING_TONE[price.standing]}>{STANDING_LABEL[price.standing]}</StatusBadge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          )
        })
      )}
    </TableCard>
  )
}

function SettlementLines({ settlement, award }: { settlement: Settlement; award: string }) {
  const client = useApiClient()
  const work = useRead<{ work: SettlementWork; statements: SettlementStatement[] }>(client, `${settlement.id}:${settlement.status}:${settlement.calculatedAt ?? ""}`, (reader) =>
    Promise.all([settlementWork(reader, settlement.id), settlement.status === "closed" ? settlementStatements(reader, settlement.id) : Promise.resolve([])]).then(([lines, statements]) => ({ work: lines, statements })),
  )
  const [downloading, setDownloading] = useState<string | null>(null)
  const download = async (statement: SettlementStatement) => {
    if (client === null || downloading !== null) return
    setDownloading(statement.id)
    try {
      const file = await settlementStatementDocument(client, statement.id)
      downloadBlob(file.fileName ?? `${statement.label}.pdf`, new Blob([file.bytes], { type: file.contentType ?? "application/pdf" }))
    } catch (error) {
      toast.error("The statement could not be read", { description: problemSentence(problemOfError(error)) })
    } finally {
      setDownloading(null)
    }
  }
  const period = periodLabel(settlement.validFrom, settlement.validTo)
  return (
    <TableCard summary={<Parts items={[award, period, settlementStanding(settlement)]} />} testId="settlement-work">
      {work.problem !== null ? (
        <p className="px-4 py-3 text-sm text-destructive-foreground">{work.problem}</p>
      ) : work.rows === null ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">Reading the settlement&rsquo;s lines…</p>
      ) : (
        <>
          {work.rows.work.lines.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">{settlement.calculatedAt === null ? "Not calculated yet: its lines appear once the company calculates it." : "No work of yours in the period."}</p>
          ) : (
            <Table data-testid="settlement-work-lines">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Route</TableHead>
                  <TableHead>Work</TableHead>
                  <TableHead>Qty</TableHead>
                  <TableHead>Price</TableHead>
                  <TableHead>Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {work.rows.work.lines.map((line) => (
                  <TableRow key={line.id} data-priced={line.serviceProviderPriceId !== null}>
                    <TableCell className="whitespace-nowrap text-sm">{line.serviceDate}</TableCell>
                    <TableCell className="text-sm">{line.routeLabel ?? "—"}</TableCell>
                    <TableCell className="text-sm">{workLabel(line)}</TableCell>
                    <TableCell className="text-sm">{line.quantity}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{lineAmount(line.unitPriceMinor, settlement.currency)}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{lineAmount(line.netMinor, settlement.currency)}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell colSpan={5} className="text-sm font-medium">
                    Net, {settlement.lineCount} line{settlement.lineCount === 1 ? "" : "s"}, excluding VAT
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm font-medium">{formatMinor(settlement.netMinor, settlement.currency)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          )}
          {settlement.status === "closed" && (
            <div className="space-y-2 border-t border-border/60 px-4 py-3">
              <h4 className="text-xs font-medium text-muted-foreground">Statements</h4>
              {work.rows.statements.length === 0 ? (
                <p className="text-sm text-muted-foreground">None yet: the statement is issued shortly after the close.</p>
              ) : (
                <ul className="space-y-1" data-testid="provider-settlement-statements">
                  {work.rows.statements.map((statement) => (
                    <li key={statement.id} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-superseded={statement.superseded}>
                      <span className={statement.superseded ? "text-muted-foreground" : undefined}>{statementLine(statement)}</span>
                      <Button variant="outline" size="sm" disabled={downloading !== null} onClick={() => void download(statement)}>
                        Download PDF
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </TableCard>
  )
}

function SettlementsCard({ settlements, awards }: { settlements: Read<Settlement[]>; awards: ReadonlyMap<string, string> }) {
  const [chosen, setChosen] = useState<string | null>(null)
  if (settlements.problem !== null) return <p className="text-sm text-destructive-foreground">{settlements.problem}</p>
  if (settlements.rows === null) return <p className="text-sm text-muted-foreground">Reading your settlements…</p>
  const rows = settlementsLatestFirst(settlements.rows)
  const shown = rows.find((row) => row.id === chosen) ?? rows[0]
  return (
    <div className="space-y-4">
      <TableCard summary={`${rows.length} settlement${rows.length === 1 ? "" : "s"}`} testId="provider-settlements">
        {rows.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">The company has opened no settlement for you yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead>Service area</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Lines</TableHead>
                <TableHead>Net</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id} data-status={row.status} data-state={row.id === shown?.id ? "selected" : undefined}>
                  <TableCell className="whitespace-nowrap text-sm font-medium">{periodLabel(row.validFrom, row.validTo)}</TableCell>
                  <TableCell className="text-sm">{awards.get(row.serviceAreaAssignmentId) ?? "—"}</TableCell>
                  <TableCell>
                    <StatusBadge tone={SETTLEMENT_TONE[row.status]}>{settlementStatusLabel(row)}</StatusBadge>
                  </TableCell>
                  <TableCell className="text-sm">{row.lineCount}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{formatMinor(row.netMinor, row.currency)}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" disabled={row.id === shown?.id} onClick={() => setChosen(row.id)}>
                      Show lines
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </TableCard>
      {shown !== undefined && <SettlementLines key={shown.id} settlement={shown} award={awards.get(shown.serviceAreaAssignmentId) ?? "Settlement"} />}
    </div>
  )
}

/** The page on the Pilot: the account's prices and settlements, each read under its own grant. */
export function ProviderMoneyPage() {
  const client = useApiClient()
  const grants = useGrants()
  const seesPrices = mayOn(grants, "commercial.service-provider-prices", "view")
  const seesSettlements = mayOn(grants, "commercial.settlements", "view")
  const seesAwards = mayOn(grants, "service-providers.service-areas", "view")
  const prices = useRead(seesPrices ? client : null, "prices", providerPriceStandings)
  const settlements = useRead(seesSettlements ? client : null, "settlements", providerSettlements)
  const awardRead = useRead(seesAwards ? client : null, "awards", providerAwards)
  const awards = awardRead.rows === null ? new Map<string, string>() : awardNames(...awardRead.rows)

  return (
    <>
      <PageTopBar>
        <Breadcrumbs items={[{ label: "Service provider workspace" }, { label: "Prices & settlements" }]} />
      </PageTopBar>
      <div className="space-y-6 p-4" data-testid="provider-money">
        <p className="text-sm text-muted-foreground">What the company pays you: your service provider prices under your awards, and the settlements it calculates and closes for you. Amounts exclude VAT.</p>
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Service provider prices</h2>
          {seesPrices ? <PricesCard prices={prices} awards={awards} /> : <p className="text-sm text-muted-foreground">The prices are not shown to your role.</p>}
        </section>
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Settlements</h2>
          {seesSettlements ? <SettlementsCard settlements={settlements} awards={awards} /> : <p className="text-sm text-muted-foreground">The settlements are not shown to your role.</p>}
        </section>
      </div>
    </>
  )
}
