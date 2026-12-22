// The parts of the screen a driver works a route on: large enough to press
// without looking, few enough to know where they are. Drawn from the theme
// alone, as the kit's are, and named for a screen reader and the tests the
// same way.
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import Svg, { Circle } from "react-native-svg"
import { CaretRight, CaretDoubleRight, Check } from "phosphor-react-native"

import { Txt, type Icon } from "./kit"
import { COLUMN, radius, space, text, TOUCH, TOUCH_COMPLETE, TOUCH_MAIN, useTheme } from "./theme"

/** The route screen's ground: a bar at the top, a content that scrolls, and a foot that does not, where the main button is always in the same place. */
export function DriveScreen({ top, children, foot, scrollKey }: { top: ReactNode; children: ReactNode; foot: ReactNode; /** What the content is of: another starts at its top. */ scrollKey: string }) {
  const theme = useTheme()
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.top}>{top}</View>
      <ScrollView key={scrollKey} style={styles.screen} contentContainerStyle={styles.content} alwaysBounceVertical={false}>
        <View style={styles.column}>{children}</View>
      </ScrollView>
      <View style={[styles.foot, { borderColor: theme.border, backgroundColor: theme.background }]}>
        <View style={styles.footColumn}>{foot}</View>
      </View>
    </SafeAreaView>
  )
}

/** A round button of one icon; `count` is said by the label too. */
export function RoundButton({ label, icon: Glyph, count = 0, onPress }: { label: string; icon: Icon; count?: number; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.round, { backgroundColor: pressed ? theme.muted : theme.card, borderColor: theme.border }]}>
      <Glyph size={24} color={theme.foreground} weight="bold" />
      {count > 0 ? (
        <View style={[styles.count, { backgroundColor: theme.primary, borderColor: theme.background }]}>
          <Text style={[styles.countText, { color: theme.primaryForeground }]}>{count > 9 ? "9+" : count}</Text>
        </View>
      ) : null}
    </Pressable>
  )
}

/** The route in the middle of the top bar: its code over how far it has come. */
export function RoutePill({ label, code, line, onPress }: { label: string; code: string; line: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.pill, { backgroundColor: pressed ? theme.muted : theme.card, borderColor: theme.border }]}>
      <Text numberOfLines={1} style={[styles.pillCode, { color: theme.foreground }]}>
        {code}
      </Text>
      <Text numberOfLines={1} style={[styles.pillLine, { color: theme.mutedForeground }]}>
        {line}
      </Text>
    </Pressable>
  )
}

/** The one thing to do next. `complete` is the largest thing on the screen; `quiet` a way on that decides nothing. */
export function MainButton({ label, icon: Glyph, onPress, disabled = false, size = "main", quiet = false }: { label: string; icon?: Icon; onPress: () => void; disabled?: boolean; size?: "main" | "complete"; quiet?: boolean }) {
  const theme = useTheme()
  const large = size === "complete"
  const colour = quiet ? theme.foreground : theme.primaryForeground
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.main, { minHeight: large ? TOUCH_COMPLETE : TOUCH_MAIN, backgroundColor: quiet ? theme.card : theme.primary, borderColor: quiet ? theme.edge : theme.primary, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 }]}
    >
      {Glyph === undefined ? null : <Glyph size={large ? 30 : 24} color={colour} weight="bold" />}
      <Text style={[large ? styles.completeLabel : styles.mainLabel, { color: colour }]}>{label}</Text>
    </Pressable>
  )
}

export type TileProps = {
  label: string
  icon: Icon
  onPress: () => void
  /** A second line: what was given before. */
  detail?: string
  /** The strongest of its row. */
  strong?: boolean
  /** Pressed already, and not to be pressed again. */
  done?: boolean
  disabled?: boolean
  wide?: boolean
}

/** A square to press, its icon over its word. */
export function Tile({ label, icon, onPress, detail, strong = false, done = false, disabled = false, wide = false }: TileProps) {
  const theme = useTheme()
  const Glyph = done ? Check : icon
  const background = done ? theme.accentTint : strong ? theme.strong : theme.card
  const colour = done ? theme.accentText : strong ? theme.strongForeground : theme.foreground
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={detail === undefined ? undefined : { text: detail }}
      accessibilityState={{ disabled: disabled || done, ...(done ? { checked: true } : {}) }}
      disabled={disabled || done}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, wide ? styles.wide : null, { backgroundColor: background, borderColor: done ? theme.accentText : strong ? theme.strong : theme.border, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }]}
    >
      <Glyph size={26} color={colour} weight="bold" />
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.tileLabel, { color: colour }]}>
        {label}
      </Text>
      {detail === undefined ? null : (
        <Text numberOfLines={1} style={[styles.tileDetail, { color: colour }]}>
          {detail}
        </Text>
      )}
    </Pressable>
  )
}

/** A word or two beside a title: a fraction, a container, a job. `alert` is what the driver must not miss. */
export function Chip({ label, tone = "plain" }: { label: string; tone?: "plain" | "accent" | "alert" }) {
  const theme = useTheme()
  const { foreground, background } = tone === "alert" ? theme.tones.destructive : tone === "accent" ? theme.tones.info : { foreground: theme.foreground, background: theme.muted }
  return (
    <View style={[styles.chip, { backgroundColor: background }]}>
      <Text style={[styles.chipLabel, { color: foreground }]}>{label}</Text>
    </View>
  )
}

/** A row to press in a list: what leads it, its words, and what stands at its end. */
export function PressRow({ label, detail, lead, end, tone, current = false, disabled = false, onPress }: { label: string; detail?: string; lead?: ReactNode; end?: ReactNode; tone?: "destructive"; current?: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={detail}
      accessibilityState={{ disabled, ...(current ? { selected: true } : {}) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: current ? theme.accentTint : pressed ? theme.muted : "transparent", opacity: disabled ? 0.5 : 1 }]}
    >
      {lead}
      <View style={styles.rowWords}>
        <Txt variant="label" {...(tone === undefined ? {} : { tone })}>
          {label}
        </Txt>
        {detail === undefined ? null : (
          <Txt variant="small" muted>
            {detail}
          </Txt>
        )}
      </View>
      {end ?? <CaretRight size={18} color={theme.mutedForeground} weight="bold" />}
    </Pressable>
  )
}

/** A stop's place in a list: its number, or the icon of what became of it. */
export function Marker({ number, icon: Glyph, current = false }: { number?: number; icon?: Icon; current?: boolean }) {
  const theme = useTheme()
  const colour = current ? theme.primaryForeground : theme.foreground
  return <View style={[styles.marker, { backgroundColor: current ? theme.primary : theme.muted }]}>{Glyph === undefined ? <Text style={[styles.markerText, { color: colour }]}>{number}</Text> : <Glyph size={18} color={colour} weight="bold" />}</View>
}

/** How long the Undo bar's place takes no press after the bar has gone: a thumb already on its way to Undo lands on nothing. */
export const UNDO_SHIELD_MS = 500

const RING = 21

export type UndoBarProps = { /** What was done: "Stop 4 completed". */ line: string; /** The button's name to a screen reader: what Undo comes to. */ name: string; secondsLeft: number; seconds: number; onUndo: () => void }

/** The last Complete, while it can be taken back: the seconds left, counted down in a ring. Null keeps nothing on the screen, but for the half second its place stays empty. */
export function UndoBar({ undo }: { undo: UndoBarProps | null }) {
  const theme = useTheme()
  const open = undo !== null
  const [standing, setStanding] = useState(open)
  if (open && !standing) setStanding(true)
  useEffect(() => {
    if (open || !standing) return
    const timer = setTimeout(() => setStanding(false), UNDO_SHIELD_MS)
    return () => clearTimeout(timer)
  }, [open, standing])
  if (undo === null) return standing ? <View testID="undo-shield" style={styles.undoPlace} /> : null
  const length = 2 * Math.PI * RING
  return (
    <View style={[styles.undo, { backgroundColor: theme.strong }]}>
      <View style={styles.ring} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Svg width={48} height={48} style={StyleSheet.absoluteFill}>
          <Circle cx={24} cy={24} r={RING} stroke={theme.strongForeground} strokeOpacity={0.25} strokeWidth={4} fill="none" />
          <Circle cx={24} cy={24} r={RING} stroke={theme.primary} strokeWidth={4} fill="none" strokeLinecap="round" strokeDasharray={[length, length]} strokeDashoffset={length * (1 - undo.secondsLeft / undo.seconds)} transform="rotate(-90 24 24)" />
        </Svg>
        <Text style={[styles.ringText, { color: theme.strongForeground }]}>{undo.secondsLeft}</Text>
      </View>
      <Text accessibilityLiveRegion="polite" style={[styles.undoLine, { color: theme.strongForeground }]}>
        {undo.line}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={undo.name} onPress={undo.onUndo} style={({ pressed }) => [styles.undoButton, { backgroundColor: theme.strongForeground, opacity: pressed ? 0.8 : 1 }]}>
        <Text style={[styles.mainLabel, { color: theme.strong }]}>Undo</Text>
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
export function SlideButton({ label, onConfirm, disabled = false }: { label: string; onConfirm: () => void; disabled?: boolean }) {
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
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={() => {
        if (!disabled) onConfirm()
      }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !disabled}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => {
        from.current = event.nativeEvent.pageX
        along.current = 0
      }}
      onResponderMove={moved}
      onResponderRelease={released}
      onResponderTerminate={back}
      style={[styles.track, { backgroundColor: theme.accentTint, borderColor: theme.accentText, opacity: disabled ? 0.45 : 1 }]}
    >
      <Text style={[styles.trackLabel, { color: theme.foreground }]}>{label}</Text>
      <Animated.View style={[styles.handle, { backgroundColor: theme.primary, transform: [{ translateX: at }] }]}>
        <CaretDoubleRight size={28} color={theme.primaryForeground} weight="bold" />
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { flexDirection: "row", alignItems: "center", gap: space.sm, width: "100%", maxWidth: COLUMN, alignSelf: "center", paddingHorizontal: space.lg, paddingVertical: space.sm },
  content: { flexGrow: 1, alignItems: "center", paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xl },
  column: { width: "100%", maxWidth: COLUMN, gap: space.lg },
  foot: { alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.lg, paddingVertical: space.md },
  footColumn: { width: "100%", maxWidth: COLUMN, gap: space.sm },
  round: { width: TOUCH, height: TOUCH, borderRadius: radius.pill, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  count: { position: "absolute", top: -4, right: -4, minWidth: 24, height: 24, borderRadius: radius.pill, borderWidth: 2, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  countText: { fontSize: 13, fontWeight: "700", lineHeight: 16 },
  pill: { flex: 1, minHeight: TOUCH, borderRadius: radius.pill, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  pillCode: { fontSize: text.label, fontWeight: "700", lineHeight: 20 },
  pillLine: { fontSize: text.small, lineHeight: 19 },
  main: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, borderRadius: radius.lg, borderWidth: 1, paddingHorizontal: space.lg, paddingVertical: space.sm },
  mainLabel: { fontSize: 19, fontWeight: "700", lineHeight: 24, textAlign: "center", flexShrink: 1 },
  completeLabel: { fontSize: 26, fontWeight: "700", lineHeight: 32 },
  tile: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 76, minHeight: 84, borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center", gap: space.xs, paddingHorizontal: space.xs, paddingVertical: space.sm },
  wide: { flexBasis: "100%" },
  tileLabel: { fontSize: text.small, fontWeight: "600", lineHeight: 20 },
  tileDetail: { fontSize: text.small, lineHeight: 18 },
  chip: { borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 5 },
  chipLabel: { fontSize: text.small, fontWeight: "600", lineHeight: 20 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 8, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  rowWords: { flex: 1, gap: 2 },
  marker: { width: 36, height: 36, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  markerText: { fontSize: text.small, fontWeight: "700" },
  undoPlace: { height: 76 },
  undo: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 76, borderRadius: 26, paddingLeft: space.md, paddingRight: space.sm, paddingVertical: space.sm },
  ring: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  ringText: { fontSize: 19, fontWeight: "700" },
  undoLine: { flex: 1, fontSize: text.body, fontWeight: "600", lineHeight: 22 },
  undoButton: { width: 128, height: 60, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  track: { height: 74, borderRadius: radius.lg, borderWidth: 1, justifyContent: "center" },
  trackLabel: { fontSize: 19, fontWeight: "700", textAlign: "center", paddingLeft: HANDLE },
  handle: { position: "absolute", left: INSET - 1, top: 5, width: HANDLE, height: 62, borderRadius: 20, alignItems: "center", justifyContent: "center" },
})
