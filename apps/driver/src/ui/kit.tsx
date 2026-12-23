// The native Driver App's parts (ADR-0014): the few things every screen is
// made of — text, a button, a chip, a note, a row, a page, a sheet — drawn
// from the theme alone and sized for a gloved thumb. They carry the roles and
// names a screen reader and the tests read: a button is `button` by its
// label, a notice `alert`, a page or a sheet a modal view under its title.
// What a form is filled in with is form.tsx, and what stands on the map
// drive.tsx.
import type { ComponentType, ReactNode } from "react"
import { Animated, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { StatusBar } from "expo-status-bar"
import { CaretDown, CaretRight, ChatText, Check, CircleNotch, CloudArrowUp, CloudSlash, Info, Phone, Truck, Warning, X, type IconProps } from "phosphor-react-native"

import { pressedStyle, useSpin } from "./motion"
import { COLUMN, FLOATS, radius, space, TOUCH, TOUCH_COMPLETE, TOUCH_MAIN, TYPE, useFoot, useTheme, type Theme, type TypeName } from "./theme"

export type Icon = ComponentType<IconProps>

export type TxtProps = {
  children: ReactNode
  variant?: TypeName
  /** `soft` for a second line, `accent` for the line over an address, `refused` for what went wrong. */
  tone?: "ink" | "soft" | "accent" | "refused"
  /** A colour the ground asks for, over the tone's. */
  color?: string
  center?: boolean
  style?: StyleProp<TextStyle>
  /** Read as a heading: a screen's own title, a part's. */
  header?: boolean
  numberOfLines?: number
  /** On one line whatever it says, a little smaller where it is longer. */
  fits?: boolean
  selectable?: boolean
}

export function Txt({ children, variant = "body", tone = "ink", color, center = false, style, header = false, numberOfLines, fits = false, selectable }: TxtProps) {
  const theme = useTheme()
  const tones = { ink: theme.ink, soft: theme.inkSoft, accent: theme.accentText, refused: theme.refused }
  return (
    // Lines are filled one after the other, as the design's are, and not evened out.
    <Text textBreakStrategy="simple" numberOfLines={fits ? 1 : numberOfLines} adjustsFontSizeToFit={fits} minimumFontScale={0.75} selectable={selectable} accessibilityRole={header ? "header" : undefined} style={[TYPE[variant], { color: color ?? tones[tone] }, center ? styles.center : null, style]}>
      {children}
    </Text>
  )
}

/** On its way: an open ring that turns. */
function Spinner({ size, color }: { size: number; color: string }) {
  const rotate = useSpin()
  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <CircleNotch size={size} color={color} weight="bold" />
    </Animated.View>
  )
}

export type ButtonVariant = "soft" | "main" | "strong" | "danger" | "float"

export type ButtonProps = {
  label: string
  /** Its name to a screen reader where the words on it do not say enough. */
  name?: string
  onPress: () => void
  variant?: ButtonVariant
  icon?: Icon
  disabled?: boolean
  /** In flight: disabled, a spinner in the icon's place. */
  busy?: boolean
  /** Takes no press for a moment, and looks it: what stands where a button just pressed stood. */
  asleep?: boolean
  /** `bar` stands at a screen's foot, `complete` is the largest thing on it. */
  size?: "plain" | "bar" | "complete"
  /** Takes what its row has left; the only one of a row takes it all. */
  grow?: boolean
  testID?: string
}

function fills(theme: Theme, variant: ButtonVariant, pressed: boolean): { background: string; ink: string } {
  if (variant === "main") return { background: pressed ? theme.accentPress : theme.accent, ink: theme.onAccent }
  if (variant === "strong") return { background: theme.strong, ink: theme.onStrong }
  if (variant === "danger") return { background: theme.refusedFill, ink: theme.onRefusedFill }
  return { background: variant === "float" ? theme.float : theme.well, ink: theme.ink }
}

const BUTTON_HEIGHT = { plain: TOUCH, bar: TOUCH_MAIN, complete: TOUCH_COMPLETE } as const

export function Button({ label, name = label, onPress, variant = "soft", icon: Glyph, disabled = false, busy = false, asleep = false, size = "plain", grow = false, testID }: ButtonProps) {
  const theme = useTheme()
  const off = disabled || busy
  const inkOf = (pressed: boolean) => (off ? theme.inkSoft : asleep ? theme.ink : fills(theme, variant, pressed).ink)
  const glyphSize = size === "complete" ? 30 : 22
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled: off || asleep, busy }}
      disabled={off || asleep}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        size === "complete" ? styles.buttonLarge : null,
        { minHeight: BUTTON_HEIGHT[size], backgroundColor: off ? theme.well : asleep ? theme.accentTint : fills(theme, variant, pressed).background },
        variant === "float" ? FLOATS : null,
        grow ? styles.grow : null,
        pressedStyle(pressed),
      ]}
    >
      {({ pressed }) => (
        <>
          {busy ? <Spinner size={glyphSize} color={inkOf(pressed)} /> : Glyph === undefined ? null : <Glyph size={glyphSize} color={inkOf(pressed)} weight="bold" />}
          <Text style={[size === "complete" ? TYPE.complete : size === "bar" ? TYPE.main : TYPE.label, styles.buttonLabel, { color: inkOf(pressed) }]}>{label}</Text>
        </>
      )}
    </Pressable>
  )
}

/** A round button of one icon. It floats on the map, stands in a well on a page, or is bare inside a field; `count` is said by the caller's label too. */
export function RoundButton({ label, icon: Glyph, count = 0, on = "map", selected, onPress }: { label: string; icon: Icon; count?: number; on?: "map" | "page" | "note" | "field"; /** A switch, and whether it is on. */ selected?: boolean; onPress: () => void }) {
  const theme = useTheme()
  const background = { map: theme.float, page: theme.well, note: theme.surface, field: "transparent" }[on]
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? {} : { selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.round, on === "field" ? styles.roundInField : null, { backgroundColor: background }, on === "map" ? FLOATS : null, pressedStyle(pressed)]}
    >
      <Glyph size={24} color={theme.ink} weight="bold" />
      {count > 0 ? <CountBadge count={count} accent /> : null}
    </Pressable>
  )
}

/** How many, at a button's corner. */
export function CountBadge({ count, accent = false }: { count: number; accent?: boolean }) {
  const theme = useTheme()
  return (
    <View style={[styles.badge, { backgroundColor: accent ? theme.accent : theme.strong }]}>
      <Text style={[TYPE.meta, styles.badgeText, { color: accent ? theme.onAccent : theme.onStrong }]}>{count > 9 ? "9+" : count}</Text>
    </View>
  )
}

export type ChipTone = "plain" | "alert" | "refused"

/** A word or two beneath a title: a fraction, a container, a job. `alert` is what the driver must not miss. */
export function Chip({ label, icon: Glyph, tone = "plain", small = false }: { label: string; icon?: Icon; tone?: ChipTone; /** Beside a row's title, which it makes no taller. */ small?: boolean }) {
  const theme = useTheme()
  const { background, ink } = { plain: { background: theme.well, ink: theme.ink }, alert: { background: theme.strong, ink: theme.onStrong }, refused: { background: theme.refusedFill, ink: theme.onRefusedFill } }[tone]
  return (
    <View style={[styles.chip, small ? styles.chipSmall : null, { backgroundColor: background }]}>
      {Glyph === undefined ? null : <Glyph size={16} color={ink} weight="bold" />}
      <Text style={[TYPE.meta, styles.chipText, { color: ink }]}>{label}</Text>
    </View>
  )
}

export const Chips = ({ children }: { children: ReactNode }) => <View style={styles.chips}>{children}</View>

/** Something to know at this place: the caretaker's note, the tank, what became of the stop. `plain` is the quieter of the two; a number to call takes the icon's place with a button. */
export function Note({ children, icon: Glyph = Info, plain = false, call, label, testID }: { children: string; icon?: Icon; plain?: boolean; call?: { number: string; onPress: () => void }; /** What the note is, to a screen reader. */ label?: string; testID?: string }) {
  const theme = useTheme()
  return (
    <View testID={testID} accessibilityLabel={label} style={[styles.note, { backgroundColor: plain ? theme.well : theme.accentTint }]}>
      {call === undefined ? <Glyph size={24} color={plain ? theme.ink : theme.accentText} weight="bold" /> : null}
      <Txt style={styles.fill}>{children}</Txt>
      {call === undefined ? null : (
        <View style={styles.noteCall}>
          <RoundButton label={`Call ${call.number}`} icon={Phone} on="note" onPress={call.onPress} />
        </View>
      )}
    </View>
  )
}

/** What was not accepted, where it was pressed: read out at once, and gone when dismissed. */
export function Notice({ title, children, onDismiss }: { title: string; children?: string; onDismiss?: () => void }) {
  const theme = useTheme()
  return (
    <View style={[styles.notice, { backgroundColor: theme.refusedFill }]}>
      <Warning size={24} color={theme.onRefusedFill} weight="bold" />
      <View accessible accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.fill}>
        <Txt variant="heading" color={theme.onRefusedFill} style={onDismiss === undefined ? null : styles.besideDismiss}>
          {title}
        </Txt>
        {children === undefined ? null : <Txt color={theme.onRefusedFill}>{children}</Txt>}
      </View>
      {onDismiss === undefined ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDismiss} style={styles.dismiss}>
          <X size={22} color={theme.onRefusedFill} weight="bold" />
        </Pressable>
      )}
    </View>
  )
}

export type SyncState = "offline" | "sending" | "refused" | "message"

export type SyncBarProps = {
  state: SyncState
  title: string
  children?: string
  action?: { label: string; name?: string; onPress: () => void }
  /** On a page it stands in a well; on the map it floats. */
  on?: "map" | "page"
  testID?: string
}

const SYNC_ICONS: Readonly<Record<Exclude<SyncState, "sending">, Icon>> = { offline: CloudSlash, refused: Warning, message: ChatText }

/** What the phone has to say of itself, one thing at a time: no connection, a slow send, a refusal, the office's word. */
export function SyncBar({ state, title, children, action, on = "map", testID }: SyncBarProps) {
  const theme = useTheme()
  const refused = state === "refused"
  const ink = refused ? theme.onRefusedFill : theme.ink
  const Glyph = state === "sending" ? null : SYNC_ICONS[state]
  return (
    <View testID={testID} style={[styles.sync, { backgroundColor: refused ? theme.refusedFill : on === "map" ? theme.float : theme.well }, on === "map" ? FLOATS : null]}>
      {Glyph === null ? <Spinner size={24} color={ink} /> : <Glyph size={24} color={ink} weight="bold" />}
      <View accessible accessibilityRole={refused ? "alert" : "summary"} accessibilityLiveRegion={refused ? "assertive" : "polite"} style={styles.syncWords}>
        <Txt variant="label" color={ink}>
          {title}
        </Txt>
        {children === undefined ? null : (
          <Txt variant="meta" color={refused ? ink : theme.inkSoft} numberOfLines={3}>
            {children}
          </Txt>
        )}
      </View>
      {action === undefined ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.name ?? action.label}
          onPress={action.onPress}
          style={({ pressed }) => [styles.syncAction, { backgroundColor: refused ? "#ffffff" : on === "map" ? theme.well : theme.surface }, pressedStyle(pressed)]}
        >
          <Txt variant="label" color={refused ? theme.onAccent : theme.ink}>
            {action.label}
          </Txt>
        </Pressable>
      )}
    </View>
  )
}

/** The app's mark: its truck on the accent. */
export function Mark({ size = 44 }: { size?: number }) {
  const theme = useTheme()
  return (
    <View style={[styles.mark, { width: size, height: size, backgroundColor: theme.accent }]}>
      <Truck size={size === 44 ? 26 : 40} color={theme.onAccent} weight="bold" />
    </View>
  )
}

/** The app and its driver, where no route is underway. */
export function Brand({ driver, on = "page" }: { driver: string | null; on?: "map" | "page" }) {
  const theme = useTheme()
  return (
    <View style={[styles.brand, on === "map" ? [styles.brandFloats, { backgroundColor: theme.float }, FLOATS] : null]}>
      <Mark />
      <View style={styles.shrink}>
        <Txt variant="heading">Driver App</Txt>
        {driver === null ? null : (
          <Txt variant="meta" tone="soft" numberOfLines={1}>
            {driver}
          </Txt>
        )}
      </View>
    </View>
  )
}

/** The circle that leads a row: an icon, or a stop's number. */
export function Marker({ icon: Glyph, number, size = 22, fill = "well", tone = "ink" }: { icon?: Icon; number?: number; /** The icon's. */ size?: number; fill?: "well" | "strong" | "accent" | "refused"; /** The icon in a well, of a row that is red. */ tone?: "ink" | "refused" }) {
  const theme = useTheme()
  const { background, ink } = { well: { background: theme.well, ink: tone === "refused" ? theme.refused : theme.ink }, strong: { background: theme.strong, ink: theme.onStrong }, accent: { background: theme.accent, ink: theme.onAccent }, refused: { background: theme.refusedFill, ink: theme.onRefusedFill } }[fill]
  return (
    <View style={[styles.marker, { backgroundColor: background }]}>
      {Glyph === undefined ? <Text style={[TYPE.heading, styles.markerText, { color: ink }]}>{number}</Text> : <Glyph size={size} color={ink} weight="bold" />}
    </View>
  )
}

/** Rows under one another, a line between each two. */
export function Rows({ children, label, choice = false }: { children: ReactNode; label?: string; /** One of the rows is picked. */ choice?: boolean }) {
  return (
    <View accessibilityRole={choice ? "radiogroup" : "list"} accessibilityLabel={label}>
      {children}
    </View>
  )
}

export type RowProps = {
  lead: ReactNode
  title: string
  /** Its name to a screen reader, where that is more than the title. */
  name?: string
  detail?: string
  /** The detail keeps to a line, cut where it is longer: a list to run an eye down. */
  oneLine?: boolean
  /** Beside the title: a chip. */
  beside?: ReactNode
  /** At the row's end; a press row without one carries a caret. */
  end?: ReactNode
  tone?: "ink" | "soft" | "refused"
  /** The first row of a list has no line over it. */
  first?: boolean
  /** One of a choice, and whether it is the picked one. */
  checked?: boolean
  /** The row the screen behind shows. */
  current?: boolean
  /** Reads only: nothing to press. */
  onPress?: () => void
  disabled?: boolean
}

/** One row of a list, a menu or a choice. */
export function ListRow({ lead, title, name = title, detail, oneLine = false, beside, end, tone = "ink", first = false, checked, current = false, onPress, disabled = false }: RowProps) {
  const theme = useTheme()
  const words = (
    <>
      {lead}
      <View style={styles.fill}>
        <View style={styles.rowLine}>
          <Txt variant="heading" tone={tone} style={styles.shrink}>
            {title}
          </Txt>
          {beside}
        </View>
        {detail === undefined ? null : (
          <Txt variant="meta" tone="soft" {...(oneLine ? { numberOfLines: 1 } : {})}>
            {detail}
          </Txt>
        )}
      </View>
      {end}
    </>
  )
  const line = first ? null : [styles.rowLined, { borderColor: theme.line }]
  if (onPress === undefined)
    return (
      <View accessible accessibilityLabel={detail === undefined ? name : `${name}, ${detail}`} style={[styles.row, line]}>
        {words}
      </View>
    )
  return (
    <Pressable
      accessibilityRole={checked === undefined ? "button" : "radio"}
      accessibilityLabel={name}
      accessibilityHint={detail}
      accessibilityState={{ disabled, ...(checked === undefined ? {} : { checked, selected: checked }), ...(current ? { selected: true } : {}) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, line, pressed || disabled ? styles.dim : null]}
    >
      {words}
    </Pressable>
  )
}

/** A way on from a menu; with `checked`, one of a choice. */
export function MenuRow({ icon, label, hint, checked, tone = "ink", ...row }: { icon: Icon; label: string; hint?: string; checked?: boolean; tone?: "ink" | "refused"; first?: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  const end = checked === undefined ? <CaretRight size={20} color={theme.inkSoft} weight="bold" /> : checked ? <Check size={24} color={theme.ink} weight="bold" /> : null
  return <ListRow lead={<Marker icon={icon} fill={checked === true ? "strong" : "well"} tone={tone} />} tone={tone} title={label} end={end} {...(hint === undefined ? {} : { detail: hint })} {...(checked === undefined ? {} : { checked })} {...row} />
}

/** What is chosen, under what it is, opening the choice. */
export function PickerRow({ icon, label, value, placeholder, hint, first = false, onPress }: { icon: Icon; label: string; value: string | null; placeholder?: string; /** Beside the value: whose choice it was. */ hint?: string; first?: boolean; onPress: () => void }) {
  const theme = useTheme()
  const said = value ?? placeholder ?? ""
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: hint === undefined ? said : `${said}, ${hint}` }} onPress={onPress} style={({ pressed }) => [styles.row, first ? null : [styles.rowLined, { borderColor: theme.line }], pressed ? styles.dim : null]}>
      <Marker icon={icon} />
      <View style={styles.fill}>
        <Txt variant="meta" tone="soft">
          {label}
        </Txt>
        <View style={styles.pickerValue}>
          <Txt variant="heading" tone={value === null ? "soft" : "ink"} style={styles.shrink}>
            {said}
          </Txt>
          {hint === undefined ? null : <Txt tone="soft">{hint}</Txt>}
        </View>
      </View>
      <CaretDown size={20} color={theme.inkSoft} weight="bold" />
    </Pressable>
  )
}

/** The foot of a screen, which does not scroll: the main button, always in the same place, and a line of what it comes to. */
export function ActionBar({ children, note, over }: { children?: ReactNode; note?: string; /** Over the buttons: the Undo. */ over?: ReactNode }) {
  const foot = useFoot()
  return (
    <View style={[styles.bar, { paddingBottom: foot }]}>
      {note === undefined ? null : (
        <Txt variant="meta" tone="soft">
          {note}
        </Txt>
      )}
      <View>
        {over}
        <View style={styles.barRow}>{children}</View>
      </View>
    </View>
  )
}

/** Nothing here, and why. */
export function Empty({ icon: Glyph, title, children }: { icon: Icon; title: string; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyDot, { backgroundColor: theme.well }]}>
        <Glyph size={40} color={theme.ink} weight="bold" />
      </View>
      <Txt variant="address" header>
        {title}
      </Txt>
      {children}
    </View>
  )
}

/** How far a route has come. */
export function ProgressBar({ done, total, track }: { done: number; total: number; track: string }) {
  const theme = useTheme()
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Stops done" accessibilityValue={{ min: 0, max: total, now: done }} style={[styles.progress, { backgroundColor: track }]}>
      <View style={[styles.progressDone, { width: `${total === 0 ? 0 : (done / total) * 100}%`, backgroundColor: theme.accent }]} />
    </View>
  )
}

export type HeadProps = {
  title: string
  sub?: string
  /** The line under the title keeps to one line, drawn a little smaller where it is longer. */
  oneLine?: boolean
  /** Asked to close: the close button; the system's back is the page's own. */
  onClose?: () => void
}

/** A page's or a card's title, with its close button. */
export function Head({ title, sub, oneLine = false, onClose, on = "card" }: HeadProps & { on?: "card" | "page" }) {
  return (
    <View style={[styles.head, on === "page" ? styles.headPage : onClose === undefined ? null : styles.headCloses]}>
      <View style={styles.headWords}>
        <Txt variant="title" header>
          {title}
        </Txt>
        {sub === undefined ? null : <Txt tone="soft" fits={oneLine}>{sub}</Txt>}
      </View>
      {onClose === undefined ? null : <RoundButton label="Close" icon={X} on="page" onPress={onClose} />}
    </View>
  )
}

/** A page's ground: the safe area, a head that stands, a body that scrolls and a foot that stays above the keyboard. */
export function Ground({ head, children, foot, fixed = false }: { head?: ReactNode; children: ReactNode; foot?: ReactNode; /** The body fills the page and does not scroll. */ fixed?: boolean }) {
  const theme = useTheme()
  const bottom = useFoot()
  // A body with nothing under it ends clear of the screen's edge itself.
  const last = foot === undefined ? { paddingBottom: bottom } : null
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.fill, { backgroundColor: theme.surface }]}>
      <StatusBar style="auto" />
      {/* Padding on Android too: a window drawn edge to edge is not resized for the keyboard, which would lie over the screen's foot. */}
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <View style={styles.column}>
          {head}
          {fixed ? (
            <View style={[styles.body, styles.fill, last]}>{children}</View>
          ) : (
            // A driver who drags the page on has done with the field: its keyboard goes.
            <ScrollView
              style={styles.fill}
              contentContainerStyle={[styles.body, styles.bodyGrows, last]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              alwaysBounceVertical={false}
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
          )}
          {foot}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

export type PageProps = HeadProps & { onClose: () => void; children: ReactNode; foot?: ReactNode; fixed?: boolean }

/** A screen of its own over the one below, for what a driver fills in or reads. Drawn while it is open and not otherwise, so a form left behind leaves nothing for the next; one opened from another is drawn inside it. */
export function Page({ onClose, children, foot, fixed, ...head }: PageProps) {
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View accessibilityViewIsModal accessibilityLabel={head.title} style={styles.fill}>
        <Ground head={<Head {...head} on="page" onClose={onClose} />} {...(foot === undefined ? {} : { foot })} {...(fixed === undefined ? {} : { fixed })}>
          {children}
        </Ground>
      </View>
    </Modal>
  )
}

/** A question over a dimmed screen, answered by its buttons, its backdrop or the system's back. */
export function Question({ title, sub, onClose, children, foot }: { title: string; sub: string; onClose: () => void; children?: ReactNode; foot: ReactNode }) {
  const theme = useTheme()
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.question}>
        <Pressable accessible={false} importantForAccessibility="no" accessibilityElementsHidden style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]} onPress={onClose} />
        <View accessibilityViewIsModal accessibilityLabel={title} style={[styles.questionCard, { backgroundColor: theme.surface }]}>
          <Head title={title} sub={sub} />
          {children === undefined ? null : <View style={styles.questionBody}>{children}</View>}
          {foot}
        </View>
      </View>
    </Modal>
  )
}

/** What a sent thing waits as, wherever it is said. */
export const WaitingIcon = CloudArrowUp

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  grow: { flexGrow: 1, flexShrink: 1 },
  center: { textAlign: "center" },
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.xl, borderRadius: radius.round },
  buttonLarge: { gap: space.md },
  buttonLabel: { textAlign: "center", flexShrink: 1 },
  round: { width: TOUCH, height: TOUCH, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  // A field with one is no higher than a field without.
  roundInField: { marginVertical: -1 },
  badge: { position: "absolute", top: -4, right: -4, minWidth: 26, height: 26, borderRadius: radius.round, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  badgeText: { fontWeight: "700", lineHeight: 18 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: 30, paddingHorizontal: space.md, borderRadius: radius.round },
  chipSmall: { minHeight: 26, paddingHorizontal: 10 },
  chipText: { fontWeight: "600", flexShrink: 1 },
  note: { flexDirection: "row", gap: space.md, paddingVertical: 14, paddingHorizontal: space.lg, borderRadius: radius.control },
  noteCall: { marginVertical: -4, marginRight: -6 },
  notice: { flexDirection: "row", gap: space.md, padding: space.lg, borderRadius: radius.control },
  besideDismiss: { paddingRight: 36 },
  dismiss: { position: "absolute", top: 0, right: 0, width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
  sync: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH, paddingVertical: space.sm, paddingLeft: space.lg, paddingRight: space.sm, borderRadius: radius.card },
  syncWords: { flex: 1, paddingVertical: space.xs },
  syncAction: { minHeight: TOUCH, justifyContent: "center", paddingHorizontal: space.lg, borderRadius: radius.round },
  mark: { alignItems: "center", justifyContent: "center", borderRadius: radius.round },
  brand: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH, paddingLeft: space.sm, paddingRight: 22, borderRadius: radius.round, flexShrink: 1 },
  brandFloats: { paddingLeft: 7 },
  marker: { width: 44, height: 44, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  markerText: { fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 68, paddingVertical: 11 },
  // The line is of the row's own height.
  rowLined: { borderTopWidth: 1, paddingTop: 10 },
  rowLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  pickerValue: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: space.xs },
  dim: { opacity: 0.6 },
  bar: { gap: space.md, paddingTop: space.md, paddingHorizontal: space.xl },
  barRow: { flexDirection: "row", gap: space.sm },
  empty: { gap: space.md, marginVertical: "auto" },
  emptyDot: { width: 96, height: 96, borderRadius: radius.round, alignItems: "center", justifyContent: "center", marginBottom: space.sm },
  progress: { height: 10, borderRadius: radius.round, overflow: "hidden" },
  progressDone: { height: "100%", borderRadius: radius.round },
  head: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.sm, paddingTop: space.md, paddingHorizontal: space.xl },
  headCloses: { paddingTop: space.xl, paddingRight: space.lg },
  headPage: { paddingRight: space.lg, paddingBottom: space.sm },
  headWords: { flex: 1, gap: 2 },
  column: { flex: 1, width: "100%", maxWidth: COLUMN, alignSelf: "center" },
  body: { gap: space.lg, paddingTop: space.sm, paddingHorizontal: space.xl, paddingBottom: space.md },
  bodyGrows: { flexGrow: 1 },
  question: { flex: 1, justifyContent: "flex-end" },
  questionCard: { width: "100%", maxWidth: COLUMN, alignSelf: "center", borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
  questionBody: { paddingTop: space.md, paddingHorizontal: space.xl },
})
