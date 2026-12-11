import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { installHint, isIos, isStandalone, watchInstallPrompt, type InstallSurroundings } from "../install-hint"

const BROWSER: InstallSurroundings = { standalone: false, ios: false, canPrompt: false, dismissed: false }

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
const IPAD_AS_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15"
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

describe("installHint", () => {
  test("offers the browser's prompt where there is one, else the Share steps on iOS, else nothing", () => {
    assert.equal(installHint({ ...BROWSER, canPrompt: true }), "prompt")
    assert.equal(installHint({ ...BROWSER, ios: true }), "ios")
    assert.equal(installHint(BROWSER), null)
  })

  test("says nothing once installed or dismissed", () => {
    assert.equal(installHint({ ...BROWSER, canPrompt: true, standalone: true }), null)
    assert.equal(installHint({ ...BROWSER, ios: true, standalone: true }), null)
    assert.equal(installHint({ ...BROWSER, canPrompt: true, dismissed: true }), null)
    assert.equal(installHint({ ...BROWSER, ios: true, dismissed: true }), null)
  })
})

describe("the device", () => {
  test("an iPhone, and an iPad naming itself a Mac, are iOS; a Mac and an Android phone are not", () => {
    assert.equal(isIos({ userAgent: IPHONE }), true)
    assert.equal(isIos({ userAgent: IPAD_AS_MAC, platform: "MacIntel", maxTouchPoints: 5 }), true)
    assert.equal(isIos({ userAgent: IPAD_AS_MAC, platform: "MacIntel", maxTouchPoints: 0 }), false)
    assert.equal(isIos({ userAgent: ANDROID, platform: "Linux armv8l", maxTouchPoints: 5 }), false)
    // Chrome's device emulation on a Mac: an Android phone's name over the Mac's platform.
    assert.equal(isIos({ userAgent: ANDROID, platform: "MacIntel", maxTouchPoints: 5 }), false)
  })

  test("standalone by iOS's flag or by the display mode", () => {
    const media = (matches: boolean) => (query: string) => ({ matches: matches && query === "(display-mode: standalone)" })
    assert.equal(isStandalone({ navigator: { userAgent: IPHONE, standalone: true }, matchMedia: media(false) }), true)
    assert.equal(isStandalone({ navigator: { userAgent: ANDROID }, matchMedia: media(true) }), true)
    assert.equal(isStandalone({ navigator: { userAgent: ANDROID }, matchMedia: media(false) }), false)
  })
})

describe("watchInstallPrompt", () => {
  function promptEvent(outcome: "accepted" | "dismissed") {
    const event = new Event("beforeinstallprompt", { cancelable: true })
    let shown = 0
    Object.assign(event, { prompt: async () => void (shown += 1), userChoice: Promise.resolve({ outcome }) })
    return { event, shown: () => shown }
  }

  test("keeps the browser's event, holding back its own bar, and asks it once", async () => {
    const target = new EventTarget()
    const watch = watchInstallPrompt(target)
    assert.equal(watch.store.getSnapshot(), null)
    assert.equal(await watch.ask(), "unavailable")

    const { event, shown } = promptEvent("accepted")
    target.dispatchEvent(event)
    assert.equal(event.defaultPrevented, true)
    assert.equal(watch.store.getSnapshot(), event)

    assert.equal(await watch.ask(), "accepted")
    assert.equal(shown(), 1)
    assert.equal(watch.store.getSnapshot(), null, "an event is used once")
    assert.equal(await watch.ask(), "unavailable")
  })

  test("lets the event go once the app is installed", () => {
    const target = new EventTarget()
    const watch = watchInstallPrompt(target)
    target.dispatchEvent(promptEvent("dismissed").event)
    target.dispatchEvent(new Event("appinstalled"))
    assert.equal(watch.store.getSnapshot(), null)
  })
})
