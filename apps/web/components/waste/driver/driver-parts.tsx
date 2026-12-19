"use client"

import Link from "next/link"
import type { ComponentProps, MouseEvent } from "react"
import { CheckCircle, ClockCounterClockwise, X } from "@phosphor-icons/react/dist/ssr"

import { Button } from "@/components/ui/button"
import { statusToneClasses } from "@/components/ui/status-badge"
import { useDriverAppState } from "@/components/waste/driver/driver-app-provider"
import type { RouteProgress } from "@waste/contracts/routes"
import { count } from "@waste/domain/text"
import type { Rejection } from "@waste/driver-app/driver-app"
import { keptNotice, tapConfirmation, type ConfirmedTap } from "@waste/driver-app/route-view"

/** A problem reported or an unload recorded, confirmed: saved on the phone while it waits, then done once the server has it (`tapConfirmation`); a rejection says its own sentence instead. */
export function TapConfirmation({ tap, onDismiss }: { tap: ConfirmedTap | null; onDismiss: () => void }) {
  const { waiting, rejections } = useDriverAppState()
  const line = tap === null ? null : tapConfirmation(tap, waiting, rejections)
  if (line === null) return null
  return (
    <div role="status" className={`flex items-start justify-between gap-2 rounded-lg px-3 py-2 text-sm ${statusToneClasses.success}`}>
      <span className="flex items-start gap-2">
        <CheckCircle aria-hidden className="mt-0.5 shrink-0" />
        {line}
      </span>
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={onDismiss}>
        <X aria-hidden />
      </Button>
    </div>
  )
}

/** The sentences the server answered rejected commands with, each dismissible. */
export function RejectionList({ rejections, onDismiss }: { rejections: readonly Rejection[]; onDismiss: (commandId: string) => void }) {
  if (rejections.length === 0) return null
  return (
    <ul className="flex flex-col gap-2">
      {rejections.map((rejection) => (
        <li key={rejection.commandId} role="alert" className="flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <span>{rejection.sentence}</span>
          <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Dismiss" onClick={() => onDismiss(rejection.commandId)}>
            <X aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  )
}

/**
 * A link between the Driver App's screens (O25 of #290): the app's own
 * navigation while the server answers, a whole page load while it does not —
 * the app's in-place move asks the server for the next screen and waits on
 * it, where a page load is answered by the shell's kept page.
 */
export function DriverLink({ href, onClick, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const { unreachable } = useDriverAppState()
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (event.defaultPrevented || !(unreachable || navigator.onLine === false)) return
    event.preventDefault()
    window.location.assign(href)
  }
  return <Link href={href} onClick={follow} {...props} />
}

/** A read the display cache stands in for (O25 of #290): the server's last answer, said so with when it came on the project's clock (#781); nothing while the read is live. */
export function KeptNotice({ readAt, timeZone }: { readAt: string | null | undefined; timeZone: string | undefined }) {
  if (readAt == null) return null
  return (
    <p role="note" aria-label="Offline copy" className="flex gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
      <ClockCounterClockwise aria-hidden className="mt-0.5 shrink-0" />
      {keptNotice(readAt, timeZone)}
    </p>
  )
}

/** "3 of 12 stops done". */
export function progressLine(progress: RouteProgress): string {
  const done = progress.total - progress.planned
  return `${done} of ${count(progress.total, "stop")} done`
}
