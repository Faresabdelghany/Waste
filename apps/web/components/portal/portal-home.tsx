"use client"

// /portal: the Properties the signed-in Customer is a party to today, each
// with the day its containers are next collected. That line is a read of its
// own per Property, so it is left out where there are many (a housing
// association's), whose days are one click away.
import Link from "next/link"
import { CaretRight } from "@phosphor-icons/react/dist/ssr"
import type { PortalCollectionDays, PortalProperty } from "@waste/contracts/portal"

import { PortalAnswer } from "@/components/portal/portal-shell"
import { usePortalRead } from "@/components/portal/use-portal-read"
import { Parts } from "@/components/ui/parts"
import { get, listAll } from "@/lib/api/client"
import { PORTAL_PATH, portalRolesSentence } from "@/lib/api/portal-session"
import { dayLabelOf } from "@/lib/public/collection-days"

/** The most properties whose next collection is read for the list. */
const NEXT_COLLECTION_FOR = 5

export function PortalHome() {
  const read = usePortalRead("properties", (client) => listAll<PortalProperty>(client, "/portal/properties"))
  return (
    <section className="space-y-3">
      <h1 className="text-base font-semibold">Your properties</h1>
      <PortalAnswer read={read} reading="Reading your properties…">
        {(properties) =>
          properties.length === 0 ? (
            <p className="text-sm text-muted-foreground">No property is yours today. If that is wrong, contact your waste company.</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {properties.map((property) => (
                <li key={property.id}>
                  <Link href={`${PORTAL_PATH}/properties/${property.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{property.name}</p>
                      <p className="text-sm text-muted-foreground">
                        <Parts items={[property.address, portalRolesSentence(property.roles)]} />
                      </p>
                      {properties.length <= NEXT_COLLECTION_FOR && <NextCollection propertyId={property.id} />}
                    </div>
                    <CaretRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )
        }
      </PortalAnswer>
    </section>
  )
}

/** The next day something is collected there; nothing where none is planned or it could not be read, which the property's page says. */
function NextCollection({ propertyId }: { propertyId: string }) {
  const read = usePortalRead(`next-collection:${propertyId}`, (client) => get<PortalCollectionDays>(client, `/portal/properties/${propertyId}/collection-days`))
  if (read.status !== "ready") return null
  const collected = read.value.days.filter((day) => day.status === "collected")
  const next = collected[0]
  if (next === undefined) return null
  const fractions = [...new Set(collected.filter((day) => day.date === next.date).flatMap((day) => day.fractions))]
  return (
    <p className="mt-1 text-sm">
      Next collection {dayLabelOf(next.date)}: {fractions.join(", ")}
    </p>
  )
}
