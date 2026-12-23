// What the driver feels without looking: a stop completed is one short
// buzz, and an action the office's server did not accept is two. A phone
// that cannot, or is set not to, stays still.
import { impactAsync, ImpactFeedbackStyle } from "expo-haptics"

/** Far enough apart to be felt as two. */
export const TWICE_AFTER_MS = 160

const buzz = () => void impactAsync(ImpactFeedbackStyle.Heavy).catch(() => undefined)

export const buzzDone = buzz

export function buzzRefused(): void {
  buzz()
  setTimeout(buzz, TWICE_AFTER_MS)
}
