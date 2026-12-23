// The native Driver App's colours and measures (ADR-0014): the tokens of its
// design system, day and night, under the design system's own names, made to
// be read in a cab in sunlight and used with a gloved thumb. The accent is a
// fill under dark text, never a text or a line on the ground, where it is too
// light to read: `accentText` is that.
import { useColorScheme, type TextStyle } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

export type Theme = {
  dark: boolean
  /** Behind everything; the cards and pages on it. */
  ground: string
  surface: string
  /** What stands on the map by itself: the round buttons, the route's pill. */
  float: string
  /** A quiet thing on a surface: a button, a tile, a chip. */
  well: string
  ink: string
  inkSoft: string
  line: string
  /** The outline of a thing to fill in or pick, which stands out where a line only parts. */
  edge: string
  /** The strongest thing after the main button: Directions, the Undo bar. */
  strong: string
  onStrong: string
  accent: string
  accentPress: string
  onAccent: string
  accentText: string
  accentTint: string
  /** What went wrong, as a text or an outline, and as a fill with the text on it. */
  refused: string
  refusedFill: string
  onRefusedFill: string
  scrim: string
  /** The map is charcoal by day too: the route is the brightest thing on it. */
  map: { ground: string; block: string; water: string; road: string; done: string }
}

/** The accent, which the app's icons are drawn on (scripts/icons.mjs, app.config.ts) and its notification wears. */
export const ACCENT = "#ff7a2f"
/** Dark on the accent and on white, by day and by night. */
export const ON_ACCENT = "#1d1f23"

export const LIGHT: Theme = {
  dark: false,
  ground: "#f3f3f2",
  surface: "#ffffff",
  float: "#ffffff",
  well: "#efeeed",
  ink: "#1d1f23",
  inkSoft: "#5c6068",
  line: "#e4e3e1",
  edge: "#85888f",
  strong: "#1d1f23",
  onStrong: "#ffffff",
  accent: ACCENT,
  accentPress: "#ea6418",
  onAccent: ON_ACCENT,
  accentText: "#a83e06",
  accentTint: "#ffeadd",
  refused: "#b3221b",
  refusedFill: "#b3221b",
  onRefusedFill: "#ffffff",
  scrim: "#10111499",
  map: { ground: "#2a2d33", block: "#31353c", water: "#212429", road: "#4a4f59", done: "#969ca7" },
}

export const DARK: Theme = {
  dark: true,
  ground: "#121316",
  surface: "#212328",
  float: "#3a3e47",
  well: "#31343b",
  ink: "#f4f4f3",
  inkSoft: "#b0b4bc",
  line: "#363a42",
  edge: "#868b95",
  strong: "#f4f4f3",
  onStrong: "#1d1f23",
  accent: ACCENT,
  accentPress: "#ea6418",
  onAccent: ON_ACCENT,
  accentText: "#ffa06b",
  accentTint: "#432818",
  refused: "#ffa198",
  refusedFill: "#c0332a",
  onRefusedFill: "#ffffff",
  scrim: "#10111499",
  map: { ground: "#17191d", block: "#1d2025", water: "#101215", road: "#363a42", done: "#868b95" },
}

export const useTheme = (): Theme => (useColorScheme() === "dark" ? DARK : LIGHT)

/** Distances in points, a 4-point grid. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 32 } as const

export const radius = { control: 18, card: 24, sheet: 32, round: 999 } as const

/** The least a thing a driver presses measures, each way: a gloved thumb's; the main button's, and Complete's, which is found without looking. */
export const TOUCH = 56
export const TOUCH_MAIN = 66
export const TOUCH_COMPLETE = 84

/** The widest the app's column grows, on a tablet. */
export const COLUMN = 520

/** What stands under the last thing on a screen: the design's, and clear of the phone's own bar where that is taller. */
export const useFoot = (): number => Math.max(space.xxl, useSafeAreaInsets().bottom + space.sm)

/** Figtree, which app.config.ts builds into the app under this name with the weights named here, and no other. */
const FONT = "Figtree"
const face = (fontWeight: "500" | "600" | "700", fontSize: number, lineHeight: number, letterSpacing = 0) => ({ fontFamily: FONT, fontWeight, fontSize, lineHeight, letterSpacing, includeFontPadding: false })

/** Every text of the app is one of these; the smallest is read at arm's length. */
export const TYPE = {
  figure: face("700", 76, 80, -3.04),
  address: face("700", 34, 38, -0.85),
  title: face("700", 26, 30, -0.52),
  job: face("700", 22, 28, -0.44),
  heading: face("600", 18, 23),
  body: face("500", 17, 24),
  main: face("700", 19, 24),
  undo: { ...face("700", 20, 24), fontVariant: ["tabular-nums"] },
  complete: face("700", 26, 30, -0.26),
  label: face("600", 16, 20),
  meta: face("500", 15, 20),
} as const satisfies Record<string, TextStyle>
export type TypeName = keyof typeof TYPE

/** What stands on the map casts a shadow; nothing else does. */
export const FLOATS = { shadowColor: "#000000", shadowOpacity: 0.28, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6 } as const
