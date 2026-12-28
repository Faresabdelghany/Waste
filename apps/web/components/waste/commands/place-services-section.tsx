"use client"
// What a property is served with, in its details (#753): the containers whose
// placement stands there today, from the containers module, each opening its
// own record. They are read through the store (`useModuleRecords`), never
// fixtures; the matching is lib/data/place-services.ts'.
import Link from "next/link"

import { Parts } from "@/components/ui/parts"
import { useModuleRecords } from "@/components/platform/business-record-store"
import { PanelList } from "@/components/platform/record-panel"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { CONTAINERS_MODULE } from "@/lib/data/containers"
import { containersAt } from "@/lib/data/place-services"
import { workspaceHref } from "@/lib/data/workspace-href"
import { moduleReadSentence } from "@/lib/api/read-state"

export function PlaceServicesSection({ record }: { record: BusinessRecord }) {
  const containers = useModuleRecords(CONTAINERS_MODULE.workspaceId, CONTAINERS_MODULE.moduleId)
  const placed = containersAt(containers.records, record.id)
  const containersUnread = moduleReadSentence(containers, "containers")

  return (
    <PanelList title="Containers" testId="place-containers" empty={containersUnread === null && placed.length === 0 ? "No container is placed at this property today." : null}>
      {containersUnread !== null ? (
        <p className="text-sm text-muted-foreground">{containersUnread}</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {placed.map((container) => (
            <li key={container.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
              <Link className="font-medium underline-offset-2 hover:underline" href={workspaceHref(CONTAINERS_MODULE, container.id)}>
                {container.name}
              </Link>
              <Parts className="text-muted-foreground" items={[container.facts["Container type"], container.facts["Waste fractions"], container.facts["Service frequency"], container.status]} />
            </li>
          ))}
        </ul>
      )}
    </PanelList>
  )
}
