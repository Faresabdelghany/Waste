// The app's few movements, none of them for a driver whose phone is set to
// reduce motion: a card rises into place, and a press gives under the thumb.
import { useEffect, useRef, useState } from "react"
import { AccessibilityInfo, Animated, Easing } from "react-native"

export const RISE_MS = 280

/** Whether the phone is set to reduce motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    let current = true
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      if (current) setReduced(on)
    })
    const change = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced)
    return () => {
      current = false
      change.remove()
    }
  }, [])
  return reduced
}

/** How far below its place a card stands, in points, risen again each time `key` changes: what is on it is not made anew. */
export function useRise(key: string, from: number): Animated.Value {
  const reduced = useReducedMotion()
  const [below] = useState(() => new Animated.Value(0))
  const shown = useRef<string | null>(null)
  useEffect(() => {
    if (shown.current === key) return
    shown.current = key
    if (reduced) return
    below.setValue(from)
    const rise = Animated.timing(below, { toValue: 0, duration: RISE_MS, easing: Easing.bezier(0.2, 0.9, 0.25, 1), useNativeDriver: true })
    rise.start()
  }, [key, reduced, below, from])
  return below
}

/** A pressed thing as drawn: a little smaller. */
export const pressedStyle = (pressed: boolean) => (pressed ? { transform: [{ scale: 0.97 }] } : null)
