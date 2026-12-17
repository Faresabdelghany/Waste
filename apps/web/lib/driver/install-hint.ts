// The Driver App's install hint (#145, installable as #106's stand-in): which
// hint the start screen shows, if any. Where the browser offers its own
// install prompt (`beforeinstallprompt`, Chrome and Edge on Android), the
// hint is a button that asks for it; on iOS, which has no prompt, it says
// how to add the app from the Share sheet. None once the app runs installed,
// once the driver has dismissed it, and none in a browser that offers
// neither. The page side is components/waste/driver/driver-install-hint.tsx.
import { createExternalStore, type ExternalStore } from "@/lib/external-store"

export type InstallHint = "prompt" | "ios" | null

export type InstallSurroundings = {
  /** Running from the home screen already. */
  standalone: boolean
  ios: boolean
  /** The browser has offered its install prompt and it has not been used. */
  canPrompt: boolean
  dismissed: boolean
}

export function installHint({ standalone, ios, canPrompt, dismissed }: InstallSurroundings): InstallHint {
  if (standalone || dismissed) return null
  if (canPrompt) return "prompt"
  if (ios) return "ios"
  return null
}

export const IOS_INSTALL_STEPS = "Tap Share, then Add to Home Screen."

type DeviceNavigator = { userAgent: string; platform?: string; maxTouchPoints?: number; standalone?: boolean }

/** An iPhone, an iPod, or an iPad, which names itself a Mac but takes touches; an emulated phone on a Mac keeps its own name. */
export function isIos(navigator: DeviceNavigator): boolean {
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return true
  return /Macintosh/.test(navigator.userAgent) && navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1
}

/** Opened from the home screen: the manifest's display mode, or iOS's own flag. */
export function isStandalone(scope: { navigator: DeviceNavigator; matchMedia?: (query: string) => { matches: boolean } }): boolean {
  if (scope.navigator.standalone === true) return true
  return scope.matchMedia?.("(display-mode: standalone)").matches ?? false
}

/** Chrome's event, not in the DOM's types. */
export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

export type InstallPrompt = {
  store: ExternalStore<InstallPromptEvent | null>
  /** Shows the browser's prompt once; the event cannot be used twice, so it is let go whatever the answer. */
  ask: () => Promise<"accepted" | "dismissed" | "unavailable">
}

type PromptTarget = Pick<EventTarget, "addEventListener">

/**
 * Keeps the browser's install prompt for the start screen. The event fires
 * once a page loads, which may be a route screen, so the Driver App's
 * provider watches from its first mount; its default — Chrome's own mini
 * bar — is held back, since the start screen offers the same. Installing
 * lets it go.
 */
export function watchInstallPrompt(target: PromptTarget): InstallPrompt {
  const store = createExternalStore<InstallPromptEvent | null>(null)
  target.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault()
    store.set(event as InstallPromptEvent)
  })
  target.addEventListener("appinstalled", () => store.set(null))
  return {
    store,
    async ask() {
      const event = store.getSnapshot()
      if (event === null) return "unavailable"
      store.set(null)
      await event.prompt()
      return (await event.userChoice).outcome
    },
  }
}
