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

/** How much of itself what stands in for a thing still being read shows: it comes and goes, slowly. */
export function usePulse(): Animated.Value {
  const reduced = useReducedMotion()
  const [shown] = useState(() => new Animated.Value(1))
  useEffect(() => {
    if (reduced) return
    const half = (toValue: number) => Animated.timing(shown, { toValue, duration: 1_400, easing: Easing.inOut(Easing.ease), useNativeDriver: true })
    const pulse = Animated.loop(Animated.sequence([half(0.55), half(1)]))
    pulse.start()
    return () => {
      pulse.stop()
      shown.setValue(1)
    }
  }, [reduced, shown])
  return shown
}

/** A turn a second, for what is on its way; it stands where motion is reduced. */
export function useSpin(): Animated.AnimatedInterpolation<string> {
  const reduced = useReducedMotion()
  const [turn] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (reduced) return
    const spin = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 1_000, easing: Easing.linear, useNativeDriver: true }))
    spin.start()
    return () => {
      spin.stop()
      turn.setValue(0)
    }
  }, [reduced, turn])
  return turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] })
}

/** A pressed thing as drawn: a little smaller. */
export const pressedStyle = (pressed: boolean) => (pressed ? { transform: [{ scale: 0.97 }] } : null)
