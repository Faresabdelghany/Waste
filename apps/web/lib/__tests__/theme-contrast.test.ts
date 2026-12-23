// The themes' text colours read on every surface they stand on: WCAG 2.1 AA,
// 4.5 to 1. The values live in app/globals.css and in the presets, so the
// check reads both and a colour changed in either is held to it.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { customThemePresets } from "@/lib/app-themes"

const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8")

/** The hex values a rule of the stylesheet declares, by name. */
function declared(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`)
  assert.notEqual(start, -1, `${selector} is in globals.css`)
  const block = css.slice(start, css.indexOf("\n}", start))
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((match) => [match[1], match[2]]))
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(one: string, other: string): number {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

for (const { id, label, palette } of customThemePresets) {
  test(`${label}: its text reads on its canvas and its raised surfaces`, () => {
    const theme = { ...declared(id === "ash" ? ":root" : ".dark"), ...declared(`:root[data-app-theme="${id}"]`) }
    const texts = ["theme-muted-foreground", "theme-primary-text", "destructive-foreground"]
    for (const text of texts) {
      for (const surface of ["theme-canvas", "theme-raised"]) {
        const ratio = contrast(theme[text], theme[surface])
        assert.ok(ratio >= 4.5, `${text} on ${surface} is ${ratio.toFixed(2)} to 1`)
      }
    }
    const button = contrast(palette.accentForeground, palette.accent)
    assert.ok(button >= 4.5, `the accent's text on the accent is ${button.toFixed(2)} to 1`)
  })
}
