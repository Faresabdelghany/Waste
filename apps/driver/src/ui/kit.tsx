// The native Driver App's parts (ADR-0014): the few things every screen is
// made of — text, a button, a card, a badge, a notice, a sheet, a field, a
// picker — drawn from the theme alone and sized for a thumb. They carry the
// roles and names a screen reader and the tests read, where the web's carry
// ARIA: a button is `button` by its label, a notice `alert` or `summary`, a
// sheet a modal view under its title.
import { createContext, useContext, useRef, useState, type ComponentRef, type ComponentType, type ReactNode } from "react"
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { CaretDown, Check, X, type IconProps } from "phosphor-react-native"

import { COLUMN, radius, space, text, TOUCH, TOUCH_MAIN, useTheme, type Tone } from "./theme"

export type Icon = ComponentType<IconProps>

type TxtVariant = "address" | "title" | "heading" | "body" | "small" | "label"

const TXT: Record<TxtVariant, TextStyle> = {
  address: { fontSize: text.address, fontWeight: "700", lineHeight: 38 },
  title: { fontSize: text.title, fontWeight: "700", lineHeight: 30 },
  heading: { fontSize: text.heading, fontWeight: "600", lineHeight: 23 },
  body: { fontSize: text.body, lineHeight: 24 },
  small: { fontSize: text.small, lineHeight: 20 },
  label: { fontSize: text.label, fontWeight: "600", lineHeight: 20 },
}

export type TxtProps = {
  children: ReactNode
  variant?: TxtVariant
  /** Muted text: a second line, a hint. */
  muted?: boolean
  tone?: Tone
  weight?: "400" | "500" | "600"
  center?: boolean
  style?: StyleProp<TextStyle>
  /** A screen's own title: read as a heading. */
  header?: boolean
  numberOfLines?: number
  selectable?: boolean
  testID?: string
}

export function Txt({ children, variant = "body", muted = false, tone, weight, center = false, style, header = false, numberOfLines, selectable, testID }: TxtProps) {
  const theme = useTheme()
  const color = tone !== undefined ? theme.tones[tone].foreground : muted ? theme.mutedForeground : theme.foreground
  return (
    <Text
      testID={testID}
      numberOfLines={numberOfLines}
      selectable={selectable}
      accessibilityRole={header || variant === "title" ? "header" : undefined}
      style={[TXT[variant], { color }, weight === undefined ? null : { fontWeight: weight }, center ? { textAlign: "center" } : null, style]}
    >
      {children}
    </Text>
  )
}

export type ButtonVariant = "primary" | "outline" | "ghost" | "destructive" | "secondary"

export type ButtonProps = {
  /** What the button says; with `iconOnly`, its name to a screen reader alone. */
  label: string
  onPress: () => void
  variant?: ButtonVariant
  icon?: Icon
  /** Draws the icon alone, a square the size of a thumb, under the label as its name. */
  iconOnly?: boolean
  disabled?: boolean
  /** In flight: disabled, a spinner in the icon's place. */
  busy?: boolean
  /** One of a group of choices, and whether it is the chosen one: said to a screen reader as selected. The caller draws the chosen one in another variant. */
  selected?: boolean
  /** Fills its row's width; a button in a row of its own does by default. */
  grow?: boolean
  size?: "default" | "large"
  style?: StyleProp<ViewStyle>
  testID?: string
}

export function Button({ label, onPress, variant = "primary", icon: IconGlyph, iconOnly = false, disabled = false, busy = false, selected, grow = false, size = "default", style, testID }: ButtonProps) {
  const theme = useTheme()
  const off = disabled || busy
  const colours: Record<ButtonVariant, { background: string; foreground: string; border: string }> = {
    primary: { background: theme.primary, foreground: theme.primaryForeground, border: "transparent" },
    destructive: { background: theme.destructive, foreground: theme.destructiveForeground, border: "transparent" },
    secondary: { background: theme.secondary, foreground: theme.foreground, border: "transparent" },
    outline: { background: theme.card, foreground: theme.foreground, border: theme.edge },
    ghost: { background: "transparent", foreground: theme.foreground, border: "transparent" },
  }
  const { background, foreground, border } = colours[variant]
  const height = size === "large" ? TOUCH_MAIN : TOUCH
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy, ...(selected === undefined ? {} : { selected }) }}
      disabled={off}
      onPress={onPress}
      hitSlop={iconOnly ? 4 : undefined}
      style={({ pressed }) => [
        styles.button,
        { minHeight: height, backgroundColor: background, borderColor: border, opacity: off ? 0.5 : pressed ? 0.8 : 1 },
        iconOnly ? { width: height, paddingHorizontal: 0 } : null,
        grow ? { flexGrow: 1, flexBasis: 0 } : null,
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={foreground} /> : IconGlyph === undefined ? null : <IconGlyph size={20} color={foreground} />}
      {iconOnly ? null : <Text style={[styles.buttonLabel, { color: foreground }]}>{label}</Text>}
    </Pressable>
  )
}

/** A bordered panel: a route, a stop, a form. */
export function Card({ children, style, tone, testID, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: Tone; testID?: string; accessibilityLabel?: string }) {
  const theme = useTheme()
  return (
    <View testID={testID} accessibilityLabel={accessibilityLabel} style={[styles.card, { backgroundColor: theme.card, borderColor: tone === undefined ? theme.border : theme.tones[tone].border }, style]}>
      {children}
    </View>
  )
}

/** A status in its tone: the web's `StatusBadge`. */
export function Badge({ label, tone = "neutral", icon: IconGlyph }: { label: string; tone?: Tone; icon?: Icon }) {
  const { tones } = useTheme()
  const { foreground, background, border } = tones[tone]
  return (
    <View style={[styles.badge, { backgroundColor: background, borderColor: border }]}>
      {IconGlyph === undefined ? null : <IconGlyph size={14} color={foreground} />}
      <Text style={[styles.badgeLabel, { color: foreground }]}>{label}</Text>
    </View>
  )
}

export type NoticeProps = {
  tone?: Tone
  icon?: Icon
  title?: string
  /** What the notice says: a string is drawn as text in the tone. Read out as one thing, so nothing pressable goes here. */
  children?: ReactNode
  /** The notice's buttons, under what it says. */
  actions?: ReactNode
  /** `alert` for what went wrong, read out at once; `status` for what the app is telling of itself; `note` for an aside. */
  role?: "alert" | "status" | "note"
  /** What a screen reader says in place of the notice's words: only where the words on screen would not read well aloud. */
  label?: string
  /** Draws a dismiss button, named `Dismiss`. */
  onDismiss?: () => void
  dashed?: boolean
  testID?: string
}

/** A bordered message: a banner, a rejection, a confirmation. Its words are one element under its role — `alert`, `summary` (a status) or `text` (a note) — and its buttons stand beside them. */
export function Notice({ tone = "neutral", icon: IconGlyph, title, children, actions, role = "status", label, onDismiss, dashed = false, testID }: NoticeProps) {
  const theme = useTheme()
  const { foreground, background, border } = theme.tones[tone]
  const colour = tone === "neutral" ? theme.foreground : foreground
  // A line alone stands level with its dismiss button, which is taller.
  const level = title === undefined && actions === undefined && onDismiss !== undefined
  return (
    <View testID={testID} style={[styles.notice, level ? { alignItems: "center" } : null, { backgroundColor: tone === "neutral" ? theme.card : background, borderColor: border, borderStyle: dashed ? "dashed" : "solid" }]}>
      {IconGlyph === undefined ? null : <IconGlyph size={20} color={tone === "neutral" ? theme.mutedForeground : foreground} style={styles.noticeIcon} />}
      <View style={styles.noticeBody}>
        <View accessible accessibilityRole={role === "alert" ? "alert" : role === "status" ? "summary" : "text"} accessibilityLiveRegion={role === "alert" ? "assertive" : role === "status" ? "polite" : "none"} accessibilityLabel={label} style={styles.noticeWords}>
          {title === undefined ? null : <Text style={[TXT.label, { color: colour }]}>{title}</Text>}
          {typeof children === "string" || typeof children === "number" ? <Text style={[TXT.body, { color: tone === "neutral" ? theme.mutedForeground : foreground }]}>{children}</Text> : children}
        </View>
        {actions === undefined ? null : <View style={styles.noticeActions}>{actions}</View>}
      </View>
      {onDismiss === undefined ? null : <Button label="Dismiss" icon={X} iconOnly variant="ghost" onPress={onDismiss} />}
    </View>
  )
}

/** A row of things side by side, wrapping where they do not fit. */
export function Row({ children, gap = space.sm, align = "center", justify, wrap = true, style }: { children: ReactNode; gap?: number; align?: ViewStyle["alignItems"]; justify?: ViewStyle["justifyContent"]; wrap?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: "row", alignItems: align, gap, flexWrap: wrap ? "wrap" : "nowrap" }, justify === undefined ? null : { justifyContent: justify }, style]}>{children}</View>
}

/** Things one under another. */
export function Stack({ children, gap = space.md, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ gap }, style]}>{children}</View>
}

const ScreenEnd = createContext<(held: boolean) => void>(() => undefined)

/**
 * For a screen's last part with a field of its own: while it holds the end, the
 * screen stays scrolled to it as the keyboard takes its room, so the button
 * under the field stands above the keys and not behind them.
 */
export const useScreenEnd = (): ((held: boolean) => void) => useContext(ScreenEnd)

/** A screen's ground: the safe area, the app's column, and a scroll where the content is taller than the phone. */
export function Screen({ children, testID }: { children: ReactNode; testID?: string }) {
  const theme = useTheme()
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const held = useRef(false)
  const height = useRef(0)
  const hold = (on: boolean) => {
    held.current = on
  }
  return (
    <SafeAreaView testID={testID} style={[styles.screen, { backgroundColor: theme.background }]}>
      {/* Padding on Android too: a window drawn edge to edge is not resized for the keyboard, which would lie over the screen's foot. */}
      <KeyboardAvoidingView style={styles.screen} behavior="padding">
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.screenContent}
          keyboardShouldPersistTaps="handled"
          // A driver who drags the page on has done with the field: its keyboard goes, and with it the field's hold on the page's end.
          keyboardDismissMode="on-drag"
          // The scroll is laid out again as the keyboard comes and goes. Its end is brought back when the keyboard takes its room, and only then: a field keeps the focus after its keyboard is put away, and a page that had scrolled on would be pulled back down as the room returned.
          onLayout={(event) => {
            const shorter = event.nativeEvent.layout.height < height.current
            height.current = event.nativeEvent.layout.height
            if (held.current && shorter) scroll.current?.scrollToEnd({ animated: true })
          }}
        >
          <ScreenEnd value={hold}>
            <View style={styles.column}>{children}</View>
          </ScreenEnd>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

/** A screen of its own over the one below, under its title, for what a driver reads and writes at length: closed by its close button or the system's back. */
export function Page({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Screen>
        <View accessibilityViewIsModal accessibilityLabel={title} style={styles.page}>
          <Row justify="space-between" wrap={false}>
            <Txt variant="title" style={styles.pageTitle}>
              {title}
            </Txt>
            <Button label="Close" icon={X} iconOnly variant="secondary" onPress={onClose} />
          </Row>
          {children}
        </View>
      </Screen>
    </Modal>
  )
}

export type SheetProps = {
  open: boolean
  /** Asked to close: the backdrop, the system's back, the close button. */
  onClose: () => void
  title: string
  description?: string
  children?: ReactNode
  /** The sheet's buttons, drawn in a row under its content. */
  footer?: ReactNode
  /** False while its content takes the finger for itself: a signature drawn down the sheet is never a scroll. */
  scrollEnabled?: boolean
  testID?: string
}

/** A dialog: a sheet rising over the screen under its title, closed by its backdrop, its close button or the system's back. Nothing is mounted while it is closed. */
export function Sheet({ open, onClose, title, description, children, footer, scrollEnabled = true, testID }: SheetProps) {
  const theme = useTheme()
  if (!open) return null
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {/* Padding on Android too, as the screen's: the sheet stands on the keyboard, its buttons in reach. */}
      <KeyboardAvoidingView style={styles.sheetGround} behavior="padding">
        <Pressable accessibilityLabel="Close" accessibilityRole="button" importantForAccessibility="no" accessibilityElementsHidden style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]} onPress={onClose} />
        <SafeAreaView edges={["bottom"]} testID={testID} accessibilityViewIsModal accessibilityLabel={title} style={[styles.sheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={styles.sheetHead}>
            <View style={styles.noticeBody}>
              <Txt variant="heading" header>
                {title}
              </Txt>
              {description === undefined ? null : <Txt muted>{description}</Txt>}
            </View>
            <Button label="Close" icon={X} iconOnly variant="ghost" onPress={onClose} />
          </View>
          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled" scrollEnabled={scrollEnabled} alwaysBounceVertical={false}>
            {children}
          </ScrollView>
          {footer === undefined ? null : <View style={styles.sheetFoot}>{footer}</View>}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  )
}

export type FieldProps = {
  label: string
  value: string
  onChangeText: (value: string) => void
  /** A second line under the label. */
  hint?: string
  /** What is wrong with the value, in the tone of a refusal. */
  error?: string | null
  multiline?: boolean
  placeholder?: string
  keyboardType?: TextInputProps["keyboardType"]
  inputMode?: TextInputProps["inputMode"]
  autoCapitalize?: TextInputProps["autoCapitalize"]
  autoComplete?: TextInputProps["autoComplete"]
  textContentType?: TextInputProps["textContentType"]
  secureTextEntry?: boolean
  autoFocus?: boolean
  maxLength?: number
  editable?: boolean
  returnKeyType?: TextInputProps["returnKeyType"]
  onSubmitEditing?: () => void
  onFocus?: () => void
  onBlur?: () => void
  testID?: string
}

/** A labelled text field, found by its label; 16-point text, which no phone zooms on. */
export function Field({ label, value, onChangeText, hint, error = null, multiline = false, placeholder, editable = true, testID, ...input }: FieldProps) {
  const theme = useTheme()
  const field = useRef<ComponentRef<typeof TextInput>>(null)
  return (
    <View style={styles.field}>
      {/* A press on the label goes to its field, as a web label's does; the field itself carries the name a screen reader says. */}
      <Pressable accessible={false} disabled={!editable} onPress={() => field.current?.focus()}>
        <Txt variant="label">{label}</Txt>
      </Pressable>
      {hint === undefined ? null : (
        <Txt variant="small" muted>
          {hint}
        </Txt>
      )}
      <TextInput
        ref={field}
        testID={testID}
        accessibilityLabel={label}
        accessibilityHint={hint}
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        editable={editable}
        placeholder={placeholder}
        placeholderTextColor={theme.mutedForeground}
        autoCorrect={false}
        textAlignVertical={multiline ? "top" : "center"}
        style={[styles.input, { color: theme.foreground, backgroundColor: theme.card, borderColor: error === null ? theme.edge : theme.tones.destructive.foreground }, multiline ? styles.inputTall : null, editable ? null : { opacity: 0.6 }]}
        {...input}
      />
      {error === null ? null : (
        <Txt variant="small" tone="destructive">
          {error}
        </Txt>
      )}
    </View>
  )
}

export type Option<Value extends string> = { value: Value; label: string; /** A second line: what the option is. */ detail?: string; disabled?: boolean }

export type SelectProps<Value extends string> = {
  label: string
  value: Value | null
  options: ReadonlyArray<Option<Value>>
  onChange: (value: Value) => void
  /** What the field reads with nothing chosen. */
  placeholder?: string
  hint?: string
  error?: string | null
  disabled?: boolean
  testID?: string
}

/**
 * One of a list, as a phone picks it: the field is a button named by its
 * label and reading its choice, and pressing it opens a sheet titled by the
 * label with one `radio` row an option. A test presses the field, then the
 * option by its label.
 */
export function Select<Value extends string>({ label, value, options, onChange, placeholder = "Choose…", hint, error = null, disabled = false, testID }: SelectProps<Value>) {
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  const chosen = options.find((option) => option.value === value)
  return (
    <View style={styles.field}>
      {/* The label opens the choices, as a field's label takes the caret: a gloved thumb lands on either. */}
      <Pressable accessible={false} disabled={disabled} onPress={() => setOpen(true)}>
        <Txt variant="label">{label}</Txt>
      </Pressable>
      {hint === undefined ? null : (
        <Txt variant="small" muted>
          {hint}
        </Txt>
      )}
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: chosen?.label ?? placeholder }}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[styles.input, styles.select, { backgroundColor: theme.card, borderColor: error === null ? theme.edge : theme.tones.destructive.foreground, opacity: disabled ? 0.5 : 1 }]}
      >
        <Text numberOfLines={1} style={[styles.selectValue, { color: chosen === undefined ? theme.mutedForeground : theme.foreground }]}>
          {chosen?.label ?? placeholder}
        </Text>
        <CaretDown size={18} color={theme.mutedForeground} />
      </Pressable>
      {error === null ? null : (
        <Txt variant="small" tone="destructive">
          {error}
        </Txt>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <View accessibilityRole="radiogroup" style={styles.options}>
          {options.map((option) => {
            const selected = option.value === value
            return (
              <Choice
                key={option.value}
                label={option.label}
                {...(option.detail === undefined ? {} : { detail: option.detail })}
                selected={selected}
                disabled={option.disabled === true}
                onPress={() => {
                  setOpen(false)
                  onChange(option.value)
                }}
              />
            )
          })}
        </View>
      </Sheet>
    </View>
  )
}

/** One of a few choices, all in sight: a `radio` row, the chosen one marked. Several go in a `radiogroup`. */
export function Choice({ label, detail, selected, disabled = false, onPress }: { label: string; detail?: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityHint={detail}
      accessibilityState={{ selected, checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.option, { borderColor: selected ? theme.accentText : theme.edge, backgroundColor: selected ? theme.accentTint : pressed ? theme.muted : theme.card, opacity: disabled ? 0.5 : 1 }]}
    >
      <View style={styles.noticeBody}>
        <Text style={[TXT.label, { color: theme.foreground }]}>{label}</Text>
        {detail === undefined ? null : <Text style={[TXT.small, { color: theme.mutedForeground }]}>{detail}</Text>}
      </View>
      {selected ? <Check size={20} color={theme.accentText} weight="bold" /> : null}
    </Pressable>
  )
}

/** A tick box with its label: the whole row is the `checkbox`. */
export function CheckRow({ label, checked, onChange, hint, disabled = false, testID }: { label: string; checked: boolean; onChange: (checked: boolean) => void; hint?: string; disabled?: boolean; testID?: string }) {
  const theme = useTheme()
  return (
    <Pressable testID={testID} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled }} disabled={disabled} onPress={() => onChange(!checked)} style={[styles.checkRow, { opacity: disabled ? 0.5 : 1 }]}>
      <View style={[styles.checkBox, { borderColor: checked ? theme.primary : theme.edge, backgroundColor: checked ? theme.primary : theme.card }]}>{checked ? <Check size={16} color={theme.primaryForeground} weight="bold" /> : null}</View>
      <View style={styles.noticeBody}>
        <Text style={[TXT.body, { color: theme.foreground }]}>{label}</Text>
        {hint === undefined ? null : <Text style={[TXT.small, { color: theme.mutedForeground }]}>{hint}</Text>}
      </View>
    </Pressable>
  )
}

/** A thin line between two parts of a card. */
export function Divider() {
  const theme = useTheme()
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.border }} />
}

const styles = StyleSheet.create({
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.md, borderWidth: 1 },
  buttonLabel: { fontSize: text.label, fontWeight: "600", textAlign: "center", flexShrink: 1 },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: space.lg, gap: space.md },
  badge: { flexDirection: "row", alignItems: "center", gap: space.xs, alignSelf: "flex-start", paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, borderWidth: 1 },
  badgeLabel: { fontSize: text.small, fontWeight: "500", lineHeight: 20 },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space.md, paddingVertical: space.sm },
  noticeIcon: { marginTop: 1 },
  noticeBody: { flex: 1, gap: space.xs },
  noticeWords: { gap: space.xs },
  noticeActions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.xs },
  screen: { flex: 1 },
  screenContent: { flexGrow: 1, alignItems: "center", paddingHorizontal: space.lg, paddingVertical: space.lg },
  column: { width: "100%", maxWidth: COLUMN, gap: space.lg },
  page: { gap: space.lg },
  pageTitle: { flexShrink: 1 },
  sheetGround: { flex: 1, justifyContent: "flex-end" },
  sheet: { maxHeight: "90%", width: "100%", maxWidth: COLUMN, alignSelf: "center", borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderWidth: 1, borderBottomWidth: 0 },
  sheetHead: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  sheetScroll: { flexGrow: 0 },
  sheetContent: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md },
  sheetFoot: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md },
  field: { gap: space.xs },
  input: { minHeight: TOUCH, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, fontSize: text.field },
  inputTall: { minHeight: 96 },
  select: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  selectValue: { flex: 1, fontSize: text.field },
  options: { gap: space.sm },
  option: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: TOUCH + 8, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  checkRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH },
  checkBox: { width: 24, height: 24, borderRadius: radius.sm, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
})
