// Whose colours a custom theme has: the ones the person keeps, else those of
// the theme in use, which their own starts from.
import assert from "node:assert/strict"
import { test } from "node:test"

import { customPaletteFor, defaultCustomTheme, getThemePreset, parseCustomTheme, serializeCustomTheme } from "@/lib/app-themes"

test("a custom theme starts from the theme in use, and is the person's own once they keep one", () => {
  const dawn = getThemePreset("dawn").palette
  const own = { ...dawn, accent: "#1B7F4F" }
  assert.deepEqual(customPaletteFor(null, "dawn"), dawn)
  assert.deepEqual(customPaletteFor(own, "dawn"), own)
  assert.deepEqual(customPaletteFor(own, "custom"), own)
  assert.deepEqual(customPaletteFor(null, "custom"), defaultCustomTheme, "a browser that lost the colours")
})

test("a theme code is six colours with commas between them, and nothing else", () => {
  const { palette } = getThemePreset("midnight")
  assert.deepEqual(parseCustomTheme(serializeCustomTheme(palette)), palette)
  assert.deepEqual(parseCustomTheme(serializeCustomTheme(palette).toLowerCase().replaceAll(",", " , ")), palette)
  for (const code of ["", "#FFFFFF", `${serializeCustomTheme(palette)},#FFFFFF`, serializeCustomTheme(palette).replace("#D25E65", "#D25")]) assert.equal(parseCustomTheme(code), null, code)
})
