// What a form of the native Driver App is filled in with (ADR-0014): a field
// for words, a pad for a number so that no small keyboard is met with a glove
// on, a choice of a few things all in sight, a tick, and how full a bin was.
import { useRef, useState, type ComponentRef } from "react"
import { Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native"
import Svg, { Path } from "react-native-svg"
import { Backspace, Check, Eye, EyeSlash, Warning } from "phosphor-react-native"

import type { FillLevel } from "@waste/domain/execution/vocabulary"
import { typeKey } from "@waste/driver-app/commands"
import { FILL_OPTIONS } from "@waste/driver-app/words/fill-levels"

import { RoundButton, Txt, type Icon } from "./kit"
import { pressedStyle } from "./motion"
import { radius, space, TOUCH, TYPE, useTheme } from "./theme"

export type TextFieldProps = {
  label: string
  value: string
  onChangeText: (value: string) => void
  /** Said beside the label: the form goes without it. */
  optional?: boolean
  /** What is wrong with the value. */
  error?: string | null
  /** Lines of room for more than a line. */
  lines?: number
  /** A password, with the eye that shows it. */
  secret?: boolean
  testID?: string
} & Pick<TextInputProps, "keyboardType" | "inputMode" | "autoCapitalize" | "autoComplete" | "textContentType" | "autoFocus" | "maxLength" | "returnKeyType" | "onSubmitEditing" | "onFocus" | "onBlur">

/** A labelled text field, found by its label. */
export function TextField({ label, value, onChangeText, optional = false, error = null, lines, secret = false, testID, ...input }: TextFieldProps) {
  const theme = useTheme()
  const field = useRef<ComponentRef<typeof TextInput>>(null)
  const [shown, setShown] = useState(false)
  return (
    <View style={styles.field}>
      {/* A press on the label goes to its field; the field itself carries the name a screen reader says. */}
      <Pressable accessible={false} onPress={() => field.current?.focus()}>
        <Txt variant="label">
          {label}
          {optional ? (
            <Txt variant="label" tone="soft">
              {" (optional)"}
            </Txt>
          ) : null}
        </Txt>
      </Pressable>
      <View style={[styles.input, { backgroundColor: theme.surface, borderColor: error === null ? theme.edge : theme.refused, borderWidth: error === null ? 1.5 : 2 }]}>
        <TextInput
          ref={field}
          testID={testID}
          accessibilityLabel={optional ? `${label} (optional)` : label}
          value={value}
          onChangeText={onChangeText}
          multiline={lines !== undefined}
          autoCorrect={false}
          cursorColor={theme.ink}
          selectionColor={theme.accent}
          secureTextEntry={secret && !shown}
          textAlignVertical={lines === undefined ? "center" : "top"}
          style={[TYPE.body, styles.typed, { color: theme.ink }, lines === undefined ? styles.oneLine : { minHeight: lines * TYPE.body.lineHeight + 30 }, secret && !shown ? styles.dots : null]}
          {...input}
        />
        {secret ? <RoundButton label={shown ? "Hide password" : "Show password"} icon={shown ? EyeSlash : Eye} on="field" onPress={() => setShown(!shown)} /> : null}
      </View>
      {error === null ? null : (
        <View accessible accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.error}>
          <Warning size={18} color={theme.refused} weight="bold" />
          <Txt variant="meta" tone="refused" style={styles.shrink}>
            {error}
          </Txt>
        </View>
      )}
    </View>
  )
}

/** A message's box: its label stands in it until something is written, and it grows with what is, up to a few lines. */
export function MessageField({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) {
  const theme = useTheme()
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={theme.inkSoft}
      value={value}
      onChangeText={onChangeText}
      multiline
      autoCapitalize="sentences"
      textAlignVertical="center"
      cursorColor={theme.ink}
      selectionColor={theme.accent}
      style={[TYPE.body, styles.message, { color: theme.ink, backgroundColor: theme.surface, borderColor: theme.edge }]}
    />
  )
}

export type Option<Value extends string> = { value: Value; label: string; /** What the option comes to. */ detail?: string }

type ChoiceProps<Value extends string> = { label: string; options: readonly Option<Value>[]; value: Value | null; onChange: (value: Value) => void }

/** One of a few, two to a row, all in sight: none is picked beforehand. One with a detail is a card of its own. */
export function Choices<Value extends string>({ label, options, value, onChange }: ChoiceProps<Value>) {
  const theme = useTheme()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.choices}>
      {options.map((option) => {
        const picked = option.value === value
        const ink = picked ? theme.onStrong : theme.ink
        const card = option.detail !== undefined
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityHint={option.detail}
            accessibilityState={{ checked: picked, selected: picked }}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [styles.choice, card ? styles.choiceCard : styles.choicePill, { backgroundColor: picked ? theme.strong : "transparent", borderColor: picked ? theme.strong : theme.edge }, pressedStyle(pressed)]}
          >
            <View style={[styles.choiceLine, card ? null : styles.choiceLineWide]}>
              {picked ? <Check size={card ? 20 : 18} color={ink} weight="bold" /> : null}
              <Txt variant={card ? "heading" : "label"} color={ink} center={!card} style={styles.shrink}>
                {option.label}
              </Txt>
            </View>
            {option.detail === undefined ? null : (
              <Txt variant="meta" color={ink}>
                {option.detail}
              </Txt>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}

/** A tick box with its label: the whole row is the `checkbox`. */
export function CheckRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }} onPress={() => onChange(!checked)} style={styles.check}>
      <View style={[styles.box, { borderColor: checked ? theme.strong : theme.edge, backgroundColor: checked ? theme.strong : "transparent" }]}>{checked ? <Check size={20} color={theme.onStrong} weight="bold" /> : null}</View>
      <Txt style={styles.shrink}>{label}</Txt>
    </Pressable>
  )
}

/** A number of the form, which a press opens the pad for; `sum` is one the others come to. */
export function NumberField({ label, unit, value, sum = false, onPress }: { label: string; unit: string; value: string; sum?: boolean; onPress?: () => void }) {
  const theme = useTheme()
  return (
    <View style={styles.number}>
      <Txt variant="label">
        {label}
        <Txt variant="label" tone="soft">{` ${unit}`}</Txt>
      </Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value === "" ? "empty" : `${value} ${unit}`}`}
        accessibilityState={{ disabled: onPress === undefined }}
        disabled={onPress === undefined}
        onPress={onPress}
        style={[styles.numberBox, { backgroundColor: sum ? theme.well : theme.surface, borderColor: sum ? theme.well : theme.edge }]}
      >
        {/* Five digits have the room they ask for; a sixth is drawn a little smaller. */}
        <Text numberOfLines={1} adjustsFontSizeToFit={value.length > 5} maxFontSizeMultiplier={1.1} style={[TYPE.title, styles.digits, { color: theme.ink }]}>
          {value}
        </Text>
      </Pressable>
    </View>
  )
}

const KEYS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  [",", "0", "del"],
] as const
const KEY_NAMES: Readonly<Record<string, string>> = { ",": "Comma", del: "Delete last digit" }

/** A number as a scale shows it, typed on keys the size of a thumb, with no more than `digits` digits before the comma. */
export function Keypad({ value, unit, digits, onChange }: { value: string; unit: string; digits: number; onChange: (value: string) => void }) {
  const theme = useTheme()
  return (
    <View style={styles.pad}>
      <View accessible accessibilityLabel={`${value === "" ? "0" : value} ${unit}`} accessibilityLiveRegion="polite" style={styles.figure}>
        <View style={styles.figureLine}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={[TYPE.figure, styles.shrink, { color: theme.ink }]}>
            {value === "" ? "0" : value}
          </Text>
          <Txt variant="title" tone="soft">
            {unit}
          </Txt>
        </View>
      </View>
      <View style={styles.keys}>
        {KEYS.map((row) => (
          <View key={row.join()} style={styles.keyRow}>
            {row.map((key) => (
              <Pressable key={key} accessibilityRole="button" accessibilityLabel={KEY_NAMES[key] ?? key} onPress={() => onChange(typeKey(value, key, digits))} style={({ pressed }) => [styles.key, { backgroundColor: pressed ? theme.line : theme.well }]}>
                {key === "del" ? <Backspace size={28} color={theme.ink} weight="bold" /> : <Txt variant="title">{key}</Txt>}
              </Pressable>
            ))}
          </View>
        ))}
      </View>
    </View>
  )
}

/** How high each level stands in its drawing; past 1 the bin is heaped. */
const HEIGHTS: Readonly<Record<FillLevel, number>> = { empty: 0, quarter: 0.25, half: 0.5, "three-quarters": 0.75, full: 1, overflowing: 1.3 }

/** A bin filled to a level: its inside is 24 units deep and narrows by 2.5 a side towards its foot. */
function Bin({ level, colour }: { level: number; colour: string }) {
  const top = 36 - Math.min(level, 1) * 24
  const side = 7 + ((top - 12) / 24) * 2.5
  const line = { fill: "none", stroke: colour, strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const
  return (
    <Svg width={68} height={80} viewBox="0 0 34 40">
      {level > 0 ? <Path d={`M${side} ${top}H${34 - side}L24.5 36h-15z`} fill={colour} /> : null}
      {level > 1 ? <Path d="M6 11c1-5 5-3 6-6s6-4 8-1 5 1 8 7z" fill={colour} /> : <Path d="M4 9h26M14 5.5h6" {...line} />}
      <Path d="M6.6 12.5L9.2 34a3 3 0 0 0 3 2.6h9.6a3 3 0 0 0 3-2.6l2.6-21.5" {...line} />
    </Svg>
  )
}

/** How full the bin was, as six drawings: one press answers it. */
export function FillPicker({ value, onPick }: { value: FillLevel | null; onPick: (fill: FillLevel) => void }) {
  const theme = useTheme()
  return (
    <View role="group" accessibilityLabel="How full it was" style={styles.fills}>
      {[0, 2, 4].map((from) => (
        <View key={from} style={styles.fillRow}>
          {FILL_OPTIONS.slice(from, from + 2).map((option) => {
            const picked = option.value === value
            const ink = picked ? theme.onStrong : theme.ink
            return (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityLabel={option.label}
                accessibilityState={{ selected: picked }}
                onPress={() => onPick(option.value)}
                style={({ pressed }) => [styles.fill, { backgroundColor: picked ? theme.strong : theme.well }, pressedStyle(pressed)]}
              >
                <Bin level={HEIGHTS[option.value]} colour={ink} />
                <Txt variant="heading" color={ink} center style={styles.fillLabel}>
                  {option.label}
                </Txt>
              </Pressable>
            )
          })}
        </View>
      ))}
    </View>
  )
}

/** A thing to add, and under it what was added; `wide` takes a row of its own. */
export function Tile({ label, icon: Glyph, value, wide = false, disabled = false, onPress }: { label: string; icon: Icon; value?: string; wide?: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  const set = value !== undefined
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={value === undefined ? undefined : { text: value }}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, wide ? styles.tileWide : null, { backgroundColor: set ? theme.accentTint : theme.well }, disabled ? styles.off : null, pressedStyle(pressed)]}
    >
      <Glyph size={28} color={set ? theme.accentText : theme.ink} weight="bold" />
      <View style={wide ? styles.tileLine : styles.tileWords}>
        <Txt variant="label">{label}</Txt>
        {value === undefined ? null : (
          <Txt variant="meta" tone="accent">
            {value}
          </Txt>
        )}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  off: { opacity: 0.5 },
  field: { gap: 7 },
  input: { flexDirection: "row", alignItems: "center", minHeight: 58, borderRadius: radius.control, overflow: "hidden" },
  typed: { flex: 1, paddingHorizontal: space.lg, paddingVertical: 15 },
  dots: { letterSpacing: 2 },
  oneLine: { paddingVertical: 0, minHeight: 55 },
  message: { flex: 1, minHeight: 58, maxHeight: 129, paddingHorizontal: space.lg, paddingVertical: 15, borderWidth: 1.5, borderRadius: radius.control },
  error: { flexDirection: "row", alignItems: "center", gap: 6 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  choice: { flexBasis: "46%", flexGrow: 1, borderWidth: 1.5 },
  choicePill: { minHeight: 60, alignItems: "center", justifyContent: "center", paddingHorizontal: space.sm, borderRadius: radius.round },
  choiceCard: { gap: 2, paddingVertical: 14, paddingHorizontal: space.lg, borderRadius: radius.control },
  choiceLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  choiceLineWide: { gap: space.sm },
  check: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH },
  box: { width: 32, height: 32, borderWidth: 2, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  number: { flex: 1, gap: 7 },
  digits: { fontVariant: ["tabular-nums"] },
  numberBox: { minHeight: 66, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xs, borderWidth: 1.5, borderRadius: radius.control },
  pad: { flex: 1 },
  figure: { flexGrow: 1, justifyContent: "center", minHeight: 90 },
  // The figure's letter spacing draws the unit three nearer, but Android leaves it off the last digit.
  figureLine: { flexDirection: "row", alignItems: "baseline", justifyContent: "center", gap: Platform.OS === "android" ? space.sm - 3 : space.sm },
  keys: { flexShrink: 1, gap: space.sm },
  // As tall as a thumb likes, and lower on a phone with no room for four of them.
  keyRow: { flexDirection: "row", gap: space.sm, height: 84, minHeight: TOUCH, flexShrink: 1 },
  key: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: radius.control },
  fills: { flex: 1, gap: space.sm },
  fillRow: { flex: 1, flexDirection: "row", gap: space.sm },
  fill: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: space.sm, borderRadius: radius.control },
  fillLabel: { lineHeight: 22 },
  tile: { flexBasis: "46%", flexGrow: 1, minHeight: 100, alignItems: "center", justifyContent: "center", gap: space.sm, padding: space.sm, borderRadius: radius.control },
  tileWide: { flexBasis: "100%", flexDirection: "row", gap: space.md, minHeight: 72 },
  tileWords: { alignItems: "center", gap: 2 },
  tileLine: { flexDirection: "row", alignItems: "baseline", gap: space.md },
})
