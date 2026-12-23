"use client"
// A property's notification zones in its details (O29 of #290, row 1.13):
// the Planning Areas of purpose `notification` its point lies in today,
// re-read when the point moves. The sentences are lib/data/property-zones.ts'.
import { useRowHistory } from "@/components/platform/use-command-support"
import type { BusinessRecord, ModuleLocation } from "@/lib/data/business-modules"
import { zonesReadable, zonesSentence } from "@/lib/data/property-zones"
import { propertyZones } from "@/lib/api/property-details"
import { readSentence } from "@/lib/api/read-state"
import { useGrants } from "@/components/platform/use-grants"
import { PanelList } from "@/components/platform/record-panel"

export function PropertyZonesSection({ record, module }: { record: BusinessRecord; module: ModuleLocation }) {
  const grants = useGrants()
  const readable = zonesReadable(grants)
  const point = record.facts.Coordinates ?? ""
  const zones = useRowHistory(module.workspaceId, module.moduleId, record, readable ? `read|${point}` : "not-granted", readable ? propertyZones : NO_ZONES)
  const read = zones.rows?.[0] ?? null

  const none = readable && zones.problem === null && read !== null && read.items.length === 0
  const sentence = readSentence({ viewed: readable, problem: zones.problem, answered: read !== null }, "notification zones") ?? (read === null ? null : zonesSentence(read, point !== ""))

  return (
    <PanelList title="Notification zones" testId="property-zones" empty={none ? sentence : null}>
      <p className="text-sm text-muted-foreground">{sentence}</p>
    </PanelList>
  )
}

const NO_ZONES = async () => []
