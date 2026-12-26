"use client"

// The parts a record's side panel is built from, in the design system's order:
// the header with every action in one row, the key facts, the other facts in
// named groups, the record's own lists, one box for the lists that hold
// nothing yet. A command surface is rendered in one place yet its buttons
// belong in the header and its empty lists in the box, so both reach their
// place through a portal: the panel offers the two places (`RecordPanelSlots`)
// and a surface never knows where they are. Outside a panel — a route's page —
// the same parts stand where they are rendered, under their own heading.

import { createContext, useContext, useId, useMemo, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { ReadRows, type RowsRead } from "@/components/platform/read-rows"
import type { PanelFact, PanelFactGroup } from "@/lib/data/record-panel"
import { cn } from "@/lib/utils"
import { Parts } from "@/components/ui/parts"

type Slots = { actions: HTMLElement | null; empty: HTMLElement | null }

/** Null outside a panel; a slot is null until the panel has mounted its element. */
const RecordPanelContext = createContext<Slots | null>(null)

const PANEL_HEADING = "text-sm font-semibold"

/** The panel's two places, as state so that what is portalled into them renders once they are mounted. */
export function useRecordPanelSlots() {
  const [actions, setActions] = useState<HTMLElement | null>(null)
  const [empty, setEmpty] = useState<HTMLElement | null>(null)
  const slots = useMemo(() => ({ actions, empty }), [actions, empty])
  return { slots, setActions, setEmpty }
}

export function RecordPanelSlots({ slots, children }: { slots: Slots; children: ReactNode }) {
  return <RecordPanelContext.Provider value={slots}>{children}</RecordPanelContext.Provider>
}

/**
 * A record's commands and what they wait for: in the panel's header, in one
 * row with its Edit — a surface's `flex` row of buttons is dissolved into it —
 * and any sentence beneath the row. `title` heads them outside a panel alone.
 */
export function PanelCommands({ title, testId, children }: { title: string; testId: string; children?: ReactNode }) {
  const slots = useContext(RecordPanelContext)
  if (slots === null) {
    return (
      <section className="space-y-3" data-testid={testId}>
        <h3 className={PANEL_HEADING}>{title}</h3>
        {children}
      </section>
    )
  }
  if (slots.actions === null) return null
  return createPortal(
    <div className="contents [&>div.flex]:contents [&>p]:order-last [&>p]:basis-full" data-testid={testId}>
      {children}
    </div>,
    slots.actions,
  )
}

/**
 * One of the record's own lists: its heading, its actions beside it, its rows.
 * `empty` is the sentence said when it holds nothing; the list then moves to
 * the panel's "Nothing recorded yet" box, its actions with it.
 */
export function PanelList({ title, testId, actions, empty = null, children }: { title: string; testId?: string; actions?: ReactNode; empty?: string | null; children?: ReactNode }) {
  const slots = useContext(RecordPanelContext)
  const headingId = useId()
  if (empty !== null && slots !== null) {
    if (slots.empty === null) return null
    return createPortal(
      <section className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5" data-testid={testId} data-empty-list="" aria-labelledby={headingId}>
        <div className="min-w-0 flex-1 basis-52">
          <h4 id={headingId} className="text-sm font-medium">
            {title}
          </h4>
          <p className="text-sm text-muted-foreground">{empty}</p>
        </div>
        {actions !== undefined && <div className="flex flex-wrap gap-2 empty:hidden">{actions}</div>}
      </section>,
      slots.empty,
    )
  }
  return (
    <section className="space-y-3" data-testid={testId} aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className={PANEL_HEADING}>
          {title}
        </h3>
        {actions !== undefined && <div className="flex flex-wrap gap-2 empty:hidden">{actions}</div>}
      </div>
      {empty === null ? children : <p className="text-sm text-muted-foreground">{empty}</p>}
    </section>
  )
}

/** A `PanelList` over a read of its own (`ReadRows`): empty once the read has answered with no row. */
export function PanelRows<T>({
  title,
  sectionTestId,
  actions,
  read,
  empty,
  label,
  testId,
  line,
}: {
  title: string
  /** The section's test id; `testId` is the rows'. */
  sectionTestId?: string
  actions?: ReactNode
  read: RowsRead<T>
  empty: string
  label: string
  testId: string
  line: (row: T, index: number) => ReactNode
}) {
  const none = read.problem === null && read.rows !== null && read.rows.length === 0
  return (
    <PanelList title={title} testId={sectionTestId} actions={actions} empty={none ? empty : null}>
      <ReadRows read={read} label={label} empty={empty} testId={testId} line={line} />
    </PanelList>
  )
}

/** The three facts a reader looks for first. */
export function PanelKeyFacts({ facts }: { facts: readonly PanelFact[] }) {
  if (facts.length === 0) return null
  return (
    <dl className="grid gap-2 sm:auto-cols-fr sm:grid-flow-col" data-testid="record-key-facts">
      {facts.map((fact) => (
        <div key={fact.label} className="min-w-0 rounded-2xl border border-border bg-muted/40 px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">{fact.label}</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold"><Parts value={fact.value} /></dd>
        </div>
      ))}
    </dl>
  )
}

/** Longer than a column of the panel reads well: it takes the row. */
const WIDE_FACT = 48

/** The other facts, two columns to a named group. */
export function PanelFactGroups({ groups }: { groups: readonly PanelFactGroup[] }) {
  return groups.map((group) => (
    <section key={group.title} className="space-y-3">
      <h3 className={PANEL_HEADING}>{group.title}</h3>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {group.facts.map((fact) => (
          <div key={fact.label} className={cn("min-w-0", fact.value.length > WIDE_FACT && "sm:col-span-2")}>
            <dt className="text-xs text-muted-foreground">{fact.label}</dt>
            <dd className="mt-0.5 whitespace-pre-line break-words text-sm"><Parts value={fact.value} /></dd>
          </div>
        ))}
      </dl>
    </section>
  ))
}

/** Every list of the record that holds nothing yet, in one box: shown once a list is in it. */
export function PanelEmptyLists({ slotRef }: { slotRef: (element: HTMLElement | null) => void }) {
  return (
    <section className="hidden space-y-3 has-[[data-empty-list]]:block" data-testid="record-empty-lists">
      <h3 className={PANEL_HEADING}>Nothing recorded yet</h3>
      <div ref={slotRef} className="divide-y divide-border/60 rounded-2xl border border-border" />
    </section>
  )
}
