"use client"

// /portal/properties/:id: one of the Customer's Properties (#383) — when its
// containers are collected and which stand there. The days are the ones the
// public calendar tells, whether or not the project publishes it.
import { useState } from "react"
import type { PortalCollectionDays, PortalContainers, PortalProperty } from "@waste/contracts/portal"
import { COLLECTION_WEEKS } from "@waste/domain/planning/public-days"

import { PortalAnswer } from "@/components/portal/portal-shell"
import { usePortalRead } from "@/components/portal/use-portal-read"
import { DateList } from "@/components/public/collection-date-list"
import { Button } from "@/components/ui/button"
import { Parts } from "@/components/ui/parts"
import { get } from "@/lib/api/client"
import { formatShortDate } from "@/lib/format/dates"
import { monthLabelOf, monthsOf } from "@/lib/public/collection-days"
import { COLLECTION_DAYS_COPY } from "@/lib/public/collection-days-copy"

export function PortalPropertyDetails({ propertyId }: { propertyId: string }) {
  const path = `/portal/properties/${encodeURIComponent(propertyId)}`
  const read = usePortalRead(path, (client) => get<PortalProperty>(client, path))
  return (
    <PortalAnswer read={read} reading="Reading your property…">
      {(property) => (
        <div className="space-y-8">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{property.name}</h1>
            <p className="text-sm text-muted-foreground">{property.address}</p>
          </div>
          <CollectionDays path={path} />
          <Containers path={path} />
        </div>
      )}
    </PortalAnswer>
  )
}

function CollectionDays({ path }: { path: string }) {
  const [weeks, setWeeks] = useState<number>(COLLECTION_WEEKS.default)
  const asked = `${path}/collection-days?weeks=${weeks}`
  const read = usePortalRead(asked, (client) => get<PortalCollectionDays>(client, asked))
  return (
    <section aria-labelledby="collection-days" className="space-y-3">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 id="collection-days" className="text-base font-semibold">
          Collection days
        </h2>
        {weeks < COLLECTION_WEEKS.max && (
          <Button variant="ghost" size="sm" onClick={() => setWeeks(COLLECTION_WEEKS.max)}>
            Show the next six months
          </Button>
        )}
      </div>
      <PortalAnswer read={read} reading="Reading your collection days…">
        {({ days }) =>
          days.length === 0 ? (
            <p className="text-sm text-muted-foreground">{COLLECTION_DAYS_COPY.noDays}</p>
          ) : (
            <div className="space-y-5">
              {monthsOf(days).map(({ month, dates }) => (
                <div key={month}>
                  <h3 className="text-sm font-medium text-muted-foreground">{monthLabelOf(`${month}-01`)}</h3>
                  <DateList dates={dates} className="mt-2 bg-transparent" />
                </div>
              ))}
            </div>
          )
        }
      </PortalAnswer>
    </section>
  )
}

function Containers({ path }: { path: string }) {
  const read = usePortalRead(`${path}/containers`, (client) => get<PortalContainers>(client, `${path}/containers`))
  return (
    <section aria-labelledby="containers" className="space-y-3">
      <h2 id="containers" className="text-base font-semibold">
        Containers
      </h2>
      <PortalAnswer read={read} reading="Reading your containers…">
        {({ items }) =>
          items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No container of its own stands at this property.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {items.map((container) => (
                <li key={container.id} className="px-4 py-3">
                  <p className="text-sm font-medium">
                    <Parts items={[container.fraction, container.type]} />
                  </p>
                  <p className="text-sm text-muted-foreground">
                    <Parts items={[container.label, `here since ${formatShortDate(container.placedOn)}`]} />
                  </p>
                </li>
              ))}
            </ul>
          )
        }
      </PortalAnswer>
    </section>
  )
}
