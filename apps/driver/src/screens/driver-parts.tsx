// What both screens say the same way (ADR-0014): a tap confirmed, the server's rejections, a read the display cache stands in for, and a route's
// progress in words.
import { CheckCircle, ClockCounterClockwise } from "phosphor-react-native"

import type { RouteProgress } from "@waste/contracts/routes"
import { count } from "@waste/domain/text"
import type { Rejection } from "@waste/driver-app/driver-app"
import { rejectionTitle } from "@waste/driver-app/stop-view"
import { keptNotice, tapConfirmation, type ConfirmedTap } from "@waste/driver-app/route-view"

import { useDriverAppState } from "../providers/phone-provider"
import { Notice, Stack } from "../ui/kit"

/** A problem reported or an unload recorded, confirmed: saved on the phone while it waits, then done once the server has it (`tapConfirmation`); a rejection says its own sentence instead. */
export function TapConfirmation({ tap, onDismiss }: { tap: ConfirmedTap | null; onDismiss: () => void }) {
  const { waiting, rejections } = useDriverAppState()
  const line = tap === null ? null : tapConfirmation(tap, waiting, rejections)
  if (line === null) return null
  return (
    <Notice tone="success" role="status" icon={CheckCircle} onDismiss={onDismiss}>
      {line}
    </Notice>
  )
}

/** The sentences the server answered rejected commands with, each dismissible. */
export function RejectionList({ rejections, onDismiss }: { rejections: readonly Rejection[]; onDismiss: (commandId: string) => void }) {
  if (rejections.length === 0) return null
  return (
    <Stack gap={8}>
      {rejections.map((rejection) => (
        <Notice key={rejection.commandId} tone="destructive" role="alert" title={rejectionTitle(rejection.kind)} onDismiss={() => onDismiss(rejection.commandId)}>
          {rejection.sentence}
        </Notice>
      ))}
    </Stack>
  )
}

/** A read the display cache stands in for (O25 of #290): the server's last answer, said so with when it came on the project's clock (#781); nothing while the read is live. */
export function KeptNotice({ readAt, timeZone }: { readAt: string | null | undefined; timeZone: string | undefined }) {
  if (readAt == null) return null
  return (
    <Notice role="note" testID="offline-copy" icon={ClockCounterClockwise} dashed>
      {keptNotice(readAt, timeZone)}
    </Notice>
  )
}

/** "3 of 12 stops done". */
export function progressLine(progress: RouteProgress): string {
  const done = progress.total - progress.planned
  return `${done} of ${count(progress.total, "stop")} done`
}
