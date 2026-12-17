"use client"

// The Driver App's install hint (#145, the rules in lib/driver/install-hint.ts):
// on the start screen alone, below the routes, so it never stands between a
// driver and a route, and dismissed for good on this phone with its X.
import { useState, useSyncExternalStore } from "react"
import { DeviceMobile, X } from "@phosphor-icons/react/dist/ssr"

import { Button } from "@/components/ui/button"
import { createExternalStore } from "@/lib/external-store"
import { installHint, IOS_INSTALL_STEPS, isIos, isStandalone, watchInstallPrompt, type InstallPrompt, type InstallPromptEvent } from "@/lib/driver/install-hint"
import { persistedStore } from "@/lib/persisted-store"
import { DRIVER_INSTALL_HINT_STORAGE_KEY } from "@/lib/storage-keys"

const keptDismissal = persistedStore<boolean>(DRIVER_INSTALL_HINT_STORAGE_KEY, { parse: (raw) => JSON.parse(raw) === true })

let tabPrompt: InstallPrompt | null = null

/** The tab's watch on the browser's install prompt, begun by the Driver App's provider on its first mount; the server's never fires. */
export function installPromptOfThisTab(): InstallPrompt {
  if (typeof window === "undefined") return { store: createExternalStore<InstallPromptEvent | null>(null), ask: () => Promise.resolve("unavailable") }
  tabPrompt ??= watchInstallPrompt(window)
  return tabPrompt
}

const noSubscription = () => () => {}

export function DriverInstallHint() {
  const prompt = installPromptOfThisTab()
  const event = useSyncExternalStore(prompt.store.subscribe, prompt.store.getSnapshot, prompt.store.getServerSnapshot)
  const onClient = useSyncExternalStore(noSubscription, () => true, () => false)
  const [dismissedNow, setDismissedNow] = useState(false)
  if (!onClient) return null

  const hint = installHint({
    standalone: isStandalone(window),
    ios: isIos(window.navigator),
    canPrompt: event !== null,
    dismissed: dismissedNow || keptDismissal.read() === true,
  })
  if (hint === null) return null

  const dismiss = () => {
    keptDismissal.write(true)
    setDismissedNow(true)
  }

  return (
    <aside aria-label="Install the Driver App" className="flex items-start gap-3 rounded-xl border border-dashed p-4">
      <DeviceMobile className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="font-medium leading-tight">Put the Driver App on your home screen</p>
        <p className="text-sm text-muted-foreground">It opens full-screen, like an app.{hint === "ios" ? ` ${IOS_INSTALL_STEPS}` : ""}</p>
        {hint === "prompt" && (
          <Button className="h-11 self-start" onClick={() => void prompt.ask()}>
            Install
          </Button>
        )}
      </div>
      <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Dismiss" onClick={dismiss}>
        <X aria-hidden />
      </Button>
    </aside>
  )
}
