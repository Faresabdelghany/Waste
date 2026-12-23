// The parts of the screen a driver works a route on (ADR-0014): the map
// behind, what floats on it, and the card at the foot with the one thing to
// do next. Large enough to press without looking, few enough to know where
// they are, and named for a screen reader and the tests as the kit's are.
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Animated, PixelRatio, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { StatusBar } from "expo-status-bar"
import Svg, { Circle } from "react-native-svg"
import { ArrowCounterClockwise, CaretDoubleRight, Check } from "phosphor-react-native"

import type { MapFrame } from "@waste/driver-app/map-view"

import { CountBadge, Head, Txt, type Icon } from "./kit"
import { pressedStyle, useReducedMotion, useRise } from "./motion"
import { COLUMN, FLOATS, radius, space, TOUCH, TOUCH_MAIN, TYPE, useFoot, useTheme } from "./theme"

/** What of the screen the map is seen through: the points covered at its top and its foot, and the opening between the buttons over the card, where the map is seen too. */
export type Covered = Pick<MapFrame, "top" | "bottom" | "opening">

/** What a card leaves of the screen however much it says: the bar at the top and what floats under it, the buttons over the card where there are any, and enough of the map between them for the stop's pin. */
const TOP_BAR = 72
const ACTS = 68
const MAP_SEEN = 64
/** Where there are buttons the pin stands between them, and the card takes the more. */
const MAP_SEEN_OVER_ACTS = 24
/** Never less than this, on a screen too low for all of it: the card's foot and a line or two. */
const LEAST_CARD = 240
const TALL = 0.74
/** A finger that pulls the handle down is still on it when it lets go. */
const PULL = { top: 0, left: 200, right: 200, bottom: 1000 } as const

export type MapScreenProps = {
  map: ReactNode
  /** The bar at the top: a way back, the route, its options. */
  top: ReactNode
  /** One thing the phone has to say, on the map beneath the bar. */
  float?: ReactNode
  /** The buttons on the map over the card: the one that stands apart, and the others at the far side. */
  acts?: { aside: ReactNode; others: ReactNode }
  /** The card's title and close button, which do not scroll. */
  head?: ReactNode
  children?: ReactNode
  /** The card's foot, which does not scroll: the main button is always in the same place. */
  bar?: ReactNode
  /** A long list's card, the same height whatever is in it. */
  tall?: boolean
  /** What the card is of: another rises into place, and starts at its top. */
  cardKey: string
  onCovered: (covered: Covered) => void
}

/** The map, and on it a card that takes the height it needs. */
export function MapScreen({ map, top, float, acts, head, children, bar, tall = false, cardKey, onCovered }: MapScreenProps) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const foot = useFoot()
  const { width, height } = useWindowDimensions()
  const below = useRise(cardKey, height * 0.18)
  const covered = useRef<Covered>({ top: 0, bottom: 0, opening: null })
  const [over, setOver] = useState(insets.top + TOP_BAR)
  const cover = (edge: "top" | "bottom", points: number) => {
    // Whole points: a card laid out again to a hair's difference moves no map.
    const next = PixelRatio.roundToNearestPixel(Math.round(points))
    if (covered.current[edge] === next) return
    covered.current = { ...covered.current, [edge]: next }
    onCovered(covered.current)
  }
  /** The buttons over the card are laid out in the column, which stands in the middle of a wide screen. */
  const openTo = (othersAt: number) => {
    const column = (width - Math.min(width, COLUMN)) / 2
    const next = { left: column + space.md + TOUCH, right: column + Math.round(othersAt), height: ACTS }
    if (covered.current.opening?.right === next.right) return
    covered.current = { ...covered.current, opening: next }
    onCovered(covered.current)
  }
  const most = Math.max(LEAST_CARD, height - over - (acts === undefined ? MAP_SEEN : ACTS + MAP_SEEN_OVER_ACTS))
  return (
    <View style={[styles.fill, { backgroundColor: theme.map.ground }]}>
      <StatusBar style="light" />
      <View style={StyleSheet.absoluteFill}>{map}</View>
      <View testID="over-card" pointerEvents="box-none" style={[styles.over, { paddingTop: insets.top }]} onLayout={({ nativeEvent: { layout } }) => {
          setOver(layout.height)
          cover("top", layout.height)
        }}
      >
        <View pointerEvents="box-none" style={styles.top}>
          {top}
        </View>
        {float === undefined || float === null ? null : <View style={styles.float}>{float}</View>}
      </View>
      <View pointerEvents="box-none" style={styles.fill} />
      <Animated.View pointerEvents="box-none" style={[styles.stand, { transform: [{ translateY: below }] }]} onLayout={(event) => cover("bottom", event.nativeEvent.layout.height)}>
        {acts === undefined ? null : (
          <View pointerEvents="box-none" style={styles.acts}>
            {acts.aside}
            <View pointerEvents="box-none" style={styles.others} onLayout={({ nativeEvent: { layout } }) => openTo(layout.x)}>
              {acts.others}
            </View>
          </View>
        )}
        <View testID="card" style={[styles.card, FLOATS, { backgroundColor: theme.surface, maxHeight: most }, tall ? { height: Math.min(most, height * TALL) } : null]}>
          {head ?? <Grab />}
          <ScrollView key={cardKey} style={tall ? styles.fill : styles.scroll} contentContainerStyle={[styles.body, bar === undefined ? { paddingBottom: foot } : null]} alwaysBounceVertical={false} showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
          {bar}
        </View>
        {/* The card risen from below leaves nothing of the map under its foot. */}
        <View style={[styles.under, { backgroundColor: theme.surface }]} />
      </Animated.View>
    </View>
  )
}

const Grab = () => {
  const theme = useTheme()
  return <View style={[styles.grab, { backgroundColor: theme.line }]} />
}

/** A list's head under a handle in place of a close button: a press on it, or a pull down, closes the list. */
export function GrabHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View>
      <Grab />
      <Head title={title} />
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} pressRetentionOffset={PULL} style={StyleSheet.absoluteFill} />
    </View>
  )
}

/** The route in the middle of the top bar: its code over how far it has come, and a way to all its stops. */
export function RoutePill({ code, line, onPress }: { code: string; line: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${code}, ${line}`} accessibilityHint="All stops" onPress={onPress} style={({ pressed }) => [styles.pill, FLOATS, { backgroundColor: theme.float }, pressedStyle(pressed)]}>
      <Txt variant="heading" numberOfLines={1}>
        {code}
      </Txt>
      <Txt variant="meta" tone="soft" numberOfLines={1}>
        {line}
      </Txt>
    </Pressable>
  )
}

/** Where the driver is: a small line, the largest one, the rest of it, and a few words beside. */
export function PlaceHead({ kicker, title, sub, children }: { kicker: string; title: string; sub: string | null; children?: ReactNode }) {
  return (
    <View>
      <Txt variant="label" tone="accent">
        {kicker}
      </Txt>
      <Txt variant="address" header style={styles.address}>
        {title}
      </Txt>
      {sub === null ? null : (
        <Txt tone="soft" style={styles.sub}>
          {sub}
        </Txt>
      )}
      {children === undefined || children === null ? null : <View style={styles.beneath}>{children}</View>}
    </View>
  )
}

export type QuickActionProps = {
  label: string
  icon: Icon
  onPress: () => void
  /** The strongest of its row. */
  strong?: boolean
  /** Pressed already, and not to be pressed again. */
  done?: boolean
  /** How many things it has added. */
  count?: number
}

/** A round thing to press at a stop, its word beneath. */
export function QuickAction({ label, icon, onPress, strong = false, done = false, count = 0 }: QuickActionProps) {
  const theme = useTheme()
  const Glyph = done ? Check : icon
  const given = done || count > 0
  const { background, ink } = given ? { background: theme.accentTint, ink: theme.accentText } : strong ? { background: theme.strong, ink: theme.onStrong } : { background: theme.well, ink: theme.ink }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={count > 0 ? { text: `${count} added` } : undefined} accessibilityState={{ disabled: done, ...(done ? { checked: true } : {}) }} disabled={done} onPress={onPress} style={styles.quick}>
      {({ pressed }) => (
        <>
          <View style={[styles.quickDot, { backgroundColor: background }, pressedStyle(pressed)]}>
            <Glyph size={27} color={ink} weight="bold" />
            {count > 0 ? <CountBadge count={count} /> : null}
          </View>
          <Txt variant="label" center>
            {label}
          </Txt>
        </>
      )}
    </Pressable>
  )
}

export const QuickActions = ({ children }: { children: ReactNode }) => <View style={styles.quicks}>{children}</View>

/** How long the Undo bar's place takes no press after the bar has gone: a thumb already on its way to Undo lands on nothing. */
export const UNDO_SHIELD_MS = 500
const FOLD_MS = 160
const UNDO_HEIGHT = 76
const RING = 20

export type UndoBarProps = { /** What was done: "Stop 4 completed". */ line: string; /** The button's name to a screen reader: what Undo comes to. */ name: string; secondsLeft: number; seconds: number; onUndo: () => void }

/** The last Complete, while it can be taken back: the seconds left, counted down in a ring. Gone, it folds away, and where it stood takes no press for half a second. */
export function UndoBar({ undo }: { undo: UndoBarProps | null }) {
  const theme = useTheme()
  const reduced = useReducedMotion()
  const open = undo !== null
  const [standing, setStanding] = useState(open)
  const [height] = useState(() => new Animated.Value(0))
  if (open && !standing) setStanding(true)
  useEffect(() => {
    if (open || !standing) return
    height.setValue(reduced ? 0 : UNDO_HEIGHT + space.md)
    const fold = Animated.timing(height, { toValue: 0, duration: reduced ? 0 : FOLD_MS, useNativeDriver: false })
    fold.start()
    const timer = setTimeout(() => setStanding(false), UNDO_SHIELD_MS)
    return () => {
      clearTimeout(timer)
      fold.stop()
    }
  }, [open, standing, reduced, height])
  if (undo === null)
    return standing ? (
      <Animated.View testID="undo-shield" style={[styles.folded, { height }]}>
        <View style={styles.shield} />
      </Animated.View>
    ) : null
  const length = 2 * Math.PI * RING
  return (
    <View style={[styles.undo, { backgroundColor: theme.strong }]}>
      <View style={styles.ring} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Svg width={48} height={48} style={StyleSheet.absoluteFill}>
          <Circle cx={24} cy={24} r={RING} stroke={theme.onStrong} strokeOpacity={0.25} strokeWidth={4} fill="none" />
          <Circle cx={24} cy={24} r={RING} stroke={theme.onStrong} strokeWidth={4} fill="none" strokeLinecap="round" strokeDasharray={[length, length]} strokeDashoffset={length * (1 - undo.secondsLeft / undo.seconds)} transform="rotate(-90 24 24)" />
        </Svg>
        <Text style={[TYPE.undo, { color: theme.onStrong }]}>{undo.secondsLeft}</Text>
      </View>
      <Text accessibilityLiveRegion="polite" style={[TYPE.heading, styles.fill, { color: theme.onStrong }]}>
        {undo.line}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={undo.name} onPress={undo.onUndo} style={({ pressed }) => [styles.undoButton, { backgroundColor: theme.surface }, pressedStyle(pressed)]}>
        <ArrowCounterClockwise size={24} color={theme.ink} weight="bold" />
        <Txt variant="undo">Undo</Txt>
      </Pressable>
    </View>
  )
}

const HANDLE = 72
const INSET = 6
/** How far along its track the handle confirms. */
const CONFIRMS_AT = 0.85
/** How long a confirmed handle rests at the end before it goes back, for a slide that came to nothing. */
const RESTS_MS = 700

/** A slide in place of a press, for what cannot be taken back: a thumb that lands on it by chance does nothing. A screen reader's double tap confirms it. */
export function SlideButton({ label, onConfirm, asleep = false }: { label: string; onConfirm: () => void; asleep?: boolean }) {
  const theme = useTheme()
  const [at] = useState(() => new Animated.Value(0))
  const [width, setWidth] = useState(0)
  const from = useRef(0)
  const along = useRef(0)
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null)
  const end = Math.max(0, width - HANDLE - 2 * INSET)
  useEffect(
    () => () => {
      if (rest.current !== null) clearTimeout(rest.current)
    },
    [],
  )
  const back = () => Animated.spring(at, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start()
  const moved = (event: GestureResponderEvent) => {
    along.current = Math.min(end, Math.max(0, event.nativeEvent.pageX - from.current))
    at.setValue(along.current)
  }
  const released = () => {
    if (end === 0 || along.current < end * CONFIRMS_AT) return back()
    at.setValue(end)
    rest.current = setTimeout(back, RESTS_MS)
    onConfirm()
  }
  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: asleep }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={() => {
        if (!asleep) onConfirm()
      }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !asleep}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => {
        from.current = event.nativeEvent.pageX
        along.current = 0
      }}
      onResponderMove={moved}
      onResponderRelease={released}
      onResponderTerminate={back}
      style={[styles.track, { backgroundColor: theme.strong }]}
    >
      <Txt variant="main" color={theme.onStrong} center>
        {label}
      </Txt>
      <Animated.View style={[styles.handle, { backgroundColor: asleep ? theme.accentTint : theme.accent, transform: [{ translateX: at }] }]}>
        <CaretDoubleRight size={28} color={asleep ? theme.ink : theme.onAccent} weight="bold" />
      </Animated.View>
    </View>
  )
}

const column = { width: "100%", maxWidth: COLUMN, alignSelf: "center" } as const

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  over: { ...column },
  top: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  float: { paddingHorizontal: space.md, paddingTop: space.xs },
  stand: { ...column },
  acts: { flexDirection: "row", justifyContent: "space-between", gap: space.sm, paddingHorizontal: space.md, paddingBottom: space.md },
  others: { flexDirection: "row", gap: space.sm },
  card: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
  under: { position: "absolute", left: 0, right: 0, top: "100%", height: 400 },
  grab: { alignSelf: "center", width: 44, height: 5, marginTop: 10, marginBottom: 2, borderRadius: radius.round },
  body: { gap: space.lg, paddingTop: space.md, paddingHorizontal: space.xl, paddingBottom: space.md },
  pill: { alignItems: "center", justifyContent: "center", minHeight: TOUCH, paddingHorizontal: 28, borderRadius: radius.round, flexShrink: 1 },
  address: { marginTop: 2 },
  sub: { ...TYPE.body, fontSize: 18, marginTop: 2 },
  beneath: { marginTop: space.md },
  quicks: { flexDirection: "row", justifyContent: "space-between", gap: space.xs },
  quick: { flex: 1, alignItems: "center", gap: 7 },
  quickDot: { width: TOUCH_MAIN, height: TOUCH_MAIN, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  folded: { zIndex: 1 },
  shield: { position: "absolute", left: 0, right: 0, bottom: space.md, height: UNDO_HEIGHT },
  undo: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: UNDO_HEIGHT, marginBottom: space.md, borderRadius: 26, paddingLeft: 14, paddingRight: space.sm, paddingVertical: space.sm },
  ring: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  undoButton: { flexDirection: "row", gap: space.sm, minWidth: 128, minHeight: 60, paddingHorizontal: space.lg, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  track: { flex: 1, height: 74, borderRadius: radius.round, justifyContent: "center", paddingLeft: HANDLE },
  handle: { position: "absolute", left: INSET, top: INSET, width: HANDLE, height: 62, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
})
