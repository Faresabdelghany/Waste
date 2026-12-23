"use client"
// What a property or a shared collection point is served with, in its
// details (#753): the subscriptions delivered there, from the agreements
// module, and the containers whose placement serves there today, from the
// containers module, each opening its own record. Both are read through the
// store (`useModuleRecords`), never fixtures; the matching is
// lib/data/place-services.ts'.
import Link from "next/link"

import { useModuleRecords } from "@/components/platform/business-record-store"
import { AGREEMENTS_MODULE } from "@/lib/data/agreements"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { CONTAINERS_MODULE } from "@/lib/data/containers"
import { containersAt, subscriptionsAt } from "@/lib/data/place-services"
import { workspaceHref } from "@/lib/data/workspace-href"
import { moduleReadSentence } from "@/lib/api/read-state"

const heading = "text-xs font-semibold uppercase tracking-wide text-muted-foreground"

export function PlaceServicesSection({ record, noun }: { record: BusinessRecord; noun: string }) {
  const agreements = useModuleRecords(AGREEMENTS_MODULE.workspaceId, AGREEMENTS_MODULE.moduleId)
  const containers = useModuleRecords(CONTAINERS_MODULE.workspaceId, CONTAINERS_MODULE.moduleId)
  const subscriptions = subscriptionsAt(agreements.records, record.id)
  const placed = containersAt(containers.records, record.id)
  const subscriptionsUnread = moduleReadSentence(agreements, "subscriptions")
  const containersUnread = moduleReadSentence(containers, "containers")

  return (
    <>
      <section className="space-y-2" data-testid="place-subscriptions" aria-label="Subscriptions">
        <h3 className={heading}>Subscriptions</h3>
        {subscriptionsUnread !== null || subscriptions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{subscriptionsUnread ?? `No subscription is delivered at this ${noun}.`}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {subscriptions.map((subscription) => (
              <li key={subscription.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                <span className="min-w-0">
                  <Link className="font-medium underline-offset-2 hover:underline" href={workspaceHref(AGREEMENTS_MODULE, subscription.id)}>
                    {subscription.facts.Product ?? subscription.name}
                  </Link>
                  <span className="text-muted-foreground"> × {subscription.facts.Quantity ?? "1"} · {subscription.facts.Agreement ?? subscription.context}</span>
                </span>
                <span className="text-muted-foreground">
                  {subscription.status} · {subscription.value}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-2" data-testid="place-containers" aria-label="Containers">
        <h3 className={heading}>Containers</h3>
        {containersUnread !== null || placed.length === 0 ? (
          <p className="text-sm text-muted-foreground">{containersUnread ?? `No container is placed at this ${noun} today.`}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {placed.map((container) => (
              <li key={container.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                <Link className="font-medium underline-offset-2 hover:underline" href={workspaceHref(CONTAINERS_MODULE, container.id)}>
                  {container.name}
                </Link>
                <span className="text-muted-foreground">{[container.facts["Container type"], container.facts["Waste fractions"], container.status].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
