// The native Driver App's colours and measures (ADR-0014): the tokens of its
// design system, day and night, made to be read in a cab in sunlight and used
// with a gloved thumb. A status's colour is a tone, as on the web
// (`StatusTone`): a screen maps what it shows to a tone and never names a
// colour of its own. The accent is a fill under dark text, never a text or a
// line on the ground, where it is too light to read: `accentText` is that.
import { useColorScheme } from "react-native"

export type Tone = "neutral" | "success" | "warning" | "info" | "highlight" | "destructive"

type ToneColours = { foreground: string; background: string; border: string }

export type Theme = {
  dark: boolean
  background: string
  foreground: string
  card: string
  muted: string
  mutedForeground: string
  /** The accent: what the main button is filled with, and the text on it. */
  primary: string
  primaryForeground: string
  /** The accent as a text, an icon or an outline, and as the ground behind them. */
  accentText: string
  accentTint: string
  secondary: string
  border: string
  /** The outline of a thing to press or fill in, which stands out where a border only parts. */
  edge: string
  /** The strongest thing after the main button: Directions, the Undo bar. */
  strong: string
  strongForeground: string
  /** What a destructive button is filled with, and the text on it. */
  destructive: string
  destructiveForeground: string
  /** The dimmed backdrop behind a sheet. */
  scrim: string
  tones: Record<Tone, ToneColours>
}

/** A colour at an opacity, as the eight-digit hex React Native reads. */
const at = (hex: string, opacity: number): string => `${hex}${Math.round(opacity * 255).toString(16).padStart(2, "0")}`

const tone = (foreground: string, base: string): ToneColours => ({ foreground, background: at(base, 0.1), border: at(base, 0.35) })

/** The app icon's blue (scripts/icons.mjs, app.config.ts), which its notification wears. */
export const PRIMARY = "#0044c0"

export const LIGHT: Theme = {
  dark: false,
  background: "#f3f3f2",
  foreground: "#1d1f23",
  card: "#ffffff",
  muted: "#efeeed",
  mutedForeground: "#5c6068",
  primary: "#ff7a2f",
  primaryForeground: "#1d1f23",
  accentText: "#a83e06",
  accentTint: "#ffeadd",
  secondary: "#efeeed",
  border: "#e4e3e1",
  edge: "#85888f",
  strong: "#1d1f23",
  strongForeground: "#ffffff",
  destructive: "#b3221b",
  destructiveForeground: "#ffffff",
  scrim: "#00000080",
  tones: {
    neutral: { foreground: "#5c6068", background: "#efeeed", border: "#e4e3e1" },
    success: tone("#0b6b33", "#00a63e"),
    warning: tone("#8f4300", "#fe9a00"),
    info: { foreground: "#a83e06", background: "#ffeadd", border: "#ff7a2f" },
    highlight: tone("#7008e7", "#7f22fe"),
    destructive: tone("#b3221b", "#b3221b"),
  },
}

export const DARK: Theme = {
  dark: true,
  background: "#121316",
  foreground: "#f4f4f3",
  card: "#212328",
  muted: "#31343b",
  mutedForeground: "#b0b4bc",
  primary: "#ff7a2f",
  primaryForeground: "#1d1f23",
  accentText: "#ffa06b",
  accentTint: "#432818",
  secondary: "#31343b",
  border: "#363a42",
  edge: "#868b95",
  strong: "#f4f4f3",
  strongForeground: "#1d1f23",
  destructive: "#c0332a",
  destructiveForeground: "#ffffff",
  scrim: "#000000a6",
  tones: {
    neutral: { foreground: "#b0b4bc", background: "#31343b", border: "#363a42" },
    success: tone("#05df72", "#00c950"),
    warning: tone("#ffb900", "#fe9a00"),
    info: { foreground: "#ffa06b", background: "#432818", border: "#ff7a2f" },
    highlight: tone("#c4b4ff", "#8e51ff"),
    destructive: tone("#ffa198", "#fb2c36"),
  },
}

export const useTheme = (): Theme => (useColorScheme() === "dark" ? DARK : LIGHT)

/** Distances in points, a 4-point grid. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const

export const radius = { sm: 6, md: 18, lg: 24, sheet: 32, pill: 999 } as const

/** Text sizes in points: the smallest is read at arm's length. */
export const text = { small: 15, label: 16, body: 17, field: 17, heading: 18, title: 26, address: 34 } as const

/** The least a thing a driver presses measures, each way: a gloved thumb's; the main button's, and Complete's, which is found without looking. */
export const TOUCH = 56
export const TOUCH_MAIN = 66
export const TOUCH_COMPLETE = 84

/** The widest the app's column grows, on a tablet. */
export const COLUMN = 520
