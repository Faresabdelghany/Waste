// The native Driver App's colours and measures (ADR-0014): the web theme's
// tokens (apps/web/app/globals.css) as the sRGB they come to, light and dark,
// so the phone's Driver App reads as the browser's. A status's colour is a
// tone, as on the web (`StatusTone`): a screen maps what it shows to a tone
// and never names a colour of its own.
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
  primary: string
  primaryForeground: string
  secondary: string
  border: string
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

/** globals.css's `--primary`, oklch(0.43 0.215 254.5): the icons' blue too (scripts/icons.mjs, app.config.ts). */
export const PRIMARY = "#0044c0"

export const LIGHT: Theme = {
  dark: false,
  background: "#fdfdfd",
  foreground: "#0a0a0a",
  card: "#ffffff",
  muted: "#f5f5f5",
  mutedForeground: "#555555",
  primary: PRIMARY,
  primaryForeground: "#fafafa",
  secondary: "#f5f5f5",
  border: "#e1e1e1",
  destructive: "#e7000b",
  destructiveForeground: "#ffffff",
  scrim: "#00000080",
  tones: {
    neutral: { foreground: "#555555", background: "#f5f5f5", border: "#e1e1e1" },
    success: tone("#008236", "#00a63e"),
    warning: tone("#bb4d00", "#fe9a00"),
    info: tone("#1447e6", "#155dfc"),
    highlight: tone("#7008e7", "#7f22fe"),
    destructive: tone("#c10007", "#e7000b"),
  },
}

export const DARK: Theme = {
  dark: true,
  background: "#161616",
  foreground: "#fafafa",
  card: "#0a0a0a",
  muted: "#262626",
  mutedForeground: "#a1a1a1",
  // The web's primary, lifted for text and outlines on the dark ground, where #0044c0 is too dim to read.
  primary: "#3b7bf6",
  primaryForeground: "#ffffff",
  secondary: "#262626",
  border: "#333333",
  destructive: "#c1121f",
  destructiveForeground: "#ffffff",
  scrim: "#000000a6",
  tones: {
    neutral: { foreground: "#a1a1a1", background: "#262626", border: "#333333" },
    success: tone("#05df72", "#00c950"),
    warning: tone("#ffb900", "#fe9a00"),
    info: tone("#51a2ff", "#2b7fff"),
    highlight: tone("#c4b4ff", "#8e51ff"),
    destructive: tone("#ff6467", "#fb2c36"),
  },
}

export const useTheme = (): Theme => (useColorScheme() === "dark" ? DARK : LIGHT)

/** Distances in points, a 4-point grid. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const

export const radius = { sm: 6, md: 8, lg: 12, pill: 999 } as const

/** Text sizes in points; a field's is 16, which no phone zooms on. */
export const text = { small: 13, body: 15, field: 16, heading: 18, title: 22 } as const

/** The least a thing a driver presses measures, each way: a gloved thumb's. */
export const TOUCH = 44

/** The widest the app's column grows, on a tablet. */
export const COLUMN = 520
