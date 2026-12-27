"use client"

// Settings › Account & appearance's theme: the presets in a drop-down, and
// beside it the person's own, whose six colours open under it once it is
// picked. A colour applies as it is written; one that is not a colour yet
// stays in its field, with why. Kept in this browser (app-theme-provider.tsx).

import { useId, useState } from "react"
import { Copy } from "@phosphor-icons/react/dist/ssr"
import { toast } from "sonner"

import {
  customThemeColorFields,
  customThemePresets,
  getThemePreset,
  isHexColor,
  isLinearThemeId,
  parseCustomTheme,
  serializeCustomTheme,
  type CustomThemePalette,
} from "@/lib/app-themes"
import { useAppTheme } from "@/components/app-theme-provider"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

function PaletteSwatches({ palette, className }: { palette: CustomThemePalette; className: string }) {
  const colors = [palette.background, palette.foreground, palette.surface, palette.surfaceForeground, palette.accent, palette.accentForeground]
  return (
    <span aria-hidden="true" className={cn("grid h-4 shrink-0 grid-cols-6 overflow-hidden rounded-full border border-border", className)}>
      {colors.map((color, index) => (
        <span key={index} style={{ backgroundColor: color }} />
      ))}
    </span>
  )
}

function ThemeName({ label, palette }: { label: string; palette: CustomThemePalette }) {
  return (
    <span className="flex items-center gap-2">
      <PaletteSwatches palette={palette} className="w-10" />
      {label}
    </span>
  )
}

export function ThemeCustomizer() {
  const { selection, customPalette, mounted, selectTheme } = useAppTheme()
  const custom = selection === "custom"
  const inUse = custom ? { label: "Custom", palette: customPalette } : getThemePreset(selection)

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-foreground">Appearance</h3>
      <div className="border-y border-border/60 px-4 py-4">
        <span className="text-sm font-medium text-foreground">Theme</span>
        <div className="mt-3 flex flex-wrap gap-2">
          <Select value={selection} disabled={!mounted} onValueChange={(next) => isLinearThemeId(next) && selectTheme(next)}>
            <SelectTrigger aria-label="Theme" className="h-9 w-60">
              {/* Named here, since the person's own theme is none of the list's. */}
              <SelectValue>
                <ThemeName label={inUse.label} palette={inUse.palette} />
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {customThemePresets.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  <ThemeName label={preset.label} palette={preset.palette} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            aria-pressed={custom}
            disabled={!mounted}
            onClick={() => selectTheme("custom")}
            className={cn("h-9 gap-3 rounded-field border-input px-3.5 shadow-none", custom && "border-primary-text ring-1 ring-primary-text dark:border-primary-text")}
          >
            Custom theme
            <PaletteSwatches palette={customPalette} className="w-20" />
          </Button>
        </div>
        {custom && mounted && <CustomColors />}
      </div>
    </div>
  )
}

function CustomColors() {
  const { customPalette, setCustomPalette } = useAppTheme()
  const id = useId()
  /** What is written and is not a colour yet, by its field. */
  const [drafts, setDrafts] = useState<Partial<Record<keyof CustomThemePalette, string>>>({})
  const [codeDraft, setCodeDraft] = useState<string | null>(null)
  const code = codeDraft ?? serializeCustomTheme(customPalette)

  const write = (field: keyof CustomThemePalette, value: string) => {
    const colour = isHexColor(value)
    setDrafts((current) => ({ ...current, [field]: colour ? undefined : value }))
    if (!colour) return
    setCustomPalette({ ...customPalette, [field]: value })
    setCodeDraft(null)
  }

  const applyCode = () => {
    const palette = parseCustomTheme(code)
    if (palette === null) {
      toast.error("Not a theme code", { description: "Write six colors with commas between them, like the one shown here." })
      return
    }
    setCustomPalette(palette)
    setDrafts({})
    setCodeDraft(null)
    toast.success("Custom theme applied")
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(serializeCustomTheme(customPalette))
      toast.success("Theme code copied")
    } catch {
      toast.error("Theme code could not be copied")
    }
  }

  return (
    <div role="group" aria-labelledby={`${id}-title`} className="mt-4 space-y-4 border-t border-border/60 pt-4">
      <p id={`${id}-title`} className="text-sm font-medium text-foreground">
        Custom colors
      </p>
      <div className="grid max-w-[860px] items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {customThemeColorFields.map((field) => {
          const kept = customPalette[field.id]
          const draft = drafts[field.id]
          const fieldId = `${id}-${field.id}`
          return (
            <div key={field.id} className="grid gap-2">
              <Label htmlFor={fieldId}>{field.label}</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={`${field.label}, pick a color`}
                  value={kept}
                  onChange={(event) => write(field.id, event.target.value)}
                  className="h-9 w-11 shrink-0 cursor-pointer rounded-field border border-input bg-background px-1.5 py-1 dark:bg-input/30"
                />
                <Input
                  id={fieldId}
                  value={draft ?? kept}
                  spellCheck={false}
                  onChange={(event) => write(field.id, event.target.value)}
                  className="font-mono uppercase"
                  aria-invalid={draft !== undefined}
                  aria-describedby={draft === undefined ? undefined : `${fieldId}-refusal`}
                />
              </div>
              {draft !== undefined && (
                <p id={`${fieldId}-refusal`} className="text-xs text-destructive-foreground">
                  Write a color as # and six characters, like #475BA1
                </p>
              )}
            </div>
          )
        })}
      </div>
      <div className="grid max-w-[860px] gap-2">
        <Label htmlFor={`${id}-code`}>Theme code</Label>
        <div className="flex flex-wrap gap-2">
          <Input id={`${id}-code`} value={code} spellCheck={false} onChange={(event) => setCodeDraft(event.target.value)} className="min-w-0 flex-[1_1_280px] font-mono uppercase" />
          <Button type="button" variant="outline" className="rounded-field" onClick={applyCode}>
            Apply code
          </Button>
          <Button type="button" variant="outline" className="rounded-field" onClick={() => void copyCode()}>
            <Copy className="h-4 w-4" />
            Copy
          </Button>
        </div>
      </div>
    </div>
  )
}
