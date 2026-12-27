"use client"

import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { usePathname } from "next/navigation"
import { useTheme } from "next-themes"

import { isPublicPath } from "@/lib/api/landing"
import { createExternalStore, type ExternalStore } from "@/lib/external-store"
import {
  customPaletteFor,
  defaultThemeSelection,
  getThemePreset,
  isCustomThemePalette,
  isDarkThemeColor,
  migrateThemeSelection,
  normalizeCustomTheme,
  PUBLIC_PAGE_THEME,
  type AppThemeSelection,
  type CustomThemePalette,
} from "@/lib/app-themes"
import { persistedStore } from "@/lib/persisted-store"
import {
  APP_THEME_SELECTION_STORAGE_KEY,
  CUSTOM_THEME_STORAGE_KEY,
} from "@/lib/storage-keys"

type AppThemeContextValue = {
  selection: AppThemeSelection
  /** The person's own colours; the theme in use's until they have made some. */
  customPalette: CustomThemePalette
  mounted: boolean
  selectTheme: (selection: AppThemeSelection) => void
  setCustomPalette: (palette: CustomThemePalette) => void
}

type AppThemeSnapshot = {
  selection: AppThemeSelection
  /** The palette the person keeps; null until they have made one. */
  keptPalette: CustomThemePalette | null
  mounted: boolean
}

type AppThemeStoreHandle = ExternalStore<AppThemeSnapshot> & {
  bindSetBaseTheme: (setBaseTheme: (theme: string) => void) => void
  actions: Pick<AppThemeContextValue, "selectTheme" | "setCustomPalette">
}

// The server (and every hydrating component) sees the default theme state —
// see lib/external-store.ts for why the context carries a stable handle
// instead of the state itself (hydration safety under streaming SSR).
const appThemeServerSnapshot: AppThemeSnapshot = {
  selection: defaultThemeSelection,
  keptPalette: null,
  mounted: false,
}

const AppThemeContext = createContext<AppThemeStoreHandle | null>(null)

function applyThemePalette(palette: CustomThemePalette) {
  const root = document.documentElement
  const normalized = normalizeCustomTheme(palette)

  root.style.setProperty("--custom-background", normalized.background)
  root.style.setProperty("--custom-foreground", normalized.foreground)
  root.style.setProperty("--custom-surface", normalized.surface)
  root.style.setProperty(
    "--custom-surface-foreground",
    normalized.surfaceForeground,
  )
  root.style.setProperty("--custom-accent", normalized.accent)
  root.style.setProperty(
    "--custom-accent-foreground",
    normalized.accentForeground,
  )
  root.dataset.customThemeTone = isDarkThemeColor(normalized.background)
    ? "dark"
    : "light"
}

function applyThemeSelection(
  selection: AppThemeSelection,
  keptPalette: CustomThemePalette | null,
  setBaseTheme: (theme: string) => void,
) {
  const root = document.documentElement
  const palette =
    selection === "custom"
      ? customPaletteFor(keptPalette, selection)
      : getThemePreset(selection).palette
  const baseTheme = isDarkThemeColor(palette.background) ? "dark" : "light"

  applyThemePalette(palette)
  root.dataset.appTheme = selection
  root.style.colorScheme = baseTheme
  setBaseTheme(baseTheme)
}

const storedPalette = persistedStore<CustomThemePalette>(CUSTOM_THEME_STORAGE_KEY, {
  parse: (raw) => {
    const parsed: unknown = JSON.parse(raw)
    return isCustomThemePalette(parsed) ? normalizeCustomTheme(parsed) : null
  },
})

const asText = { parse: (raw: string) => raw, serialize: (value: string) => value }

const keptSelection = persistedStore<string>(APP_THEME_SELECTION_STORAGE_KEY, asText)

/** The base theme next-themes keeps under its own key, which a browser holds from before there was a selection. */
const keptBaseTheme = persistedStore<string>("theme", asText)

/** The selection kept, else the base theme migrated, else the default; a storage that cannot be read leaves the default. */
function readStoredSelection(): AppThemeSelection {
  const prefersDark = window.matchMedia(
    "(prefers-color-scheme: dark)",
  ).matches
  return (
    migrateThemeSelection(keptSelection.read(), prefersDark) ??
    migrateThemeSelection(keptBaseTheme.read(), prefersDark) ??
    (prefersDark ? "midnight" : defaultThemeSelection)
  )
}

function createAppThemeStore(): AppThemeStoreHandle {
  const store = createExternalStore<AppThemeSnapshot>(appThemeServerSnapshot)
  // next-themes' setter comes from a hook, so the provider binds it after
  // mount; the actions always run long after binding.
  let setBaseTheme: (theme: string) => void = () => {}

  const selectTheme = (nextSelection: AppThemeSelection) => {
    const { keptPalette, selection } = store.getSnapshot()
    // A first custom theme starts from the theme in use, and is the person's own from then on.
    if (nextSelection === "custom" && keptPalette === null) {
      setCustomPalette(customPaletteFor(null, selection))
    }
    store.set((current) => ({ ...current, selection: nextSelection }))
    applyThemeSelection(
      nextSelection,
      store.getSnapshot().keptPalette,
      setBaseTheme,
    )
    // Where the storage refuses it, the selected theme still applies for the current session.
    keptSelection.write(nextSelection)
  }

  const setCustomPalette = (nextPalette: CustomThemePalette) => {
    const normalized = normalizeCustomTheme(nextPalette)
    store.set((current) => ({ ...current, keptPalette: normalized }))
    if (store.getSnapshot().selection === "custom") {
      applyThemeSelection("custom", normalized, setBaseTheme)
    }
    storedPalette.write(normalized)
  }

  return {
    ...store,
    bindSetBaseTheme: (next) => {
      setBaseTheme = next
    },
    actions: { selectTheme, setCustomPalette },
  }
}

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const { setTheme: setBaseTheme } = useTheme()
  const [store] = useState(createAppThemeStore)
  // A public page (#506) takes PUBLIC_PAGE_THEME whatever the browser holds, and writes and follows nothing stored.
  // Seeded from the address so the first effect is already right; PublicPathWatch follows client navigation.
  const [publicPage, setPublicPage] = useState(() => typeof window !== "undefined" && isPublicPath(window.location.pathname))

  useEffect(() => {
    store.bindSetBaseTheme(setBaseTheme)
  }, [setBaseTheme, store])

  useEffect(() => {
    if (publicPage) {
      store.set({ selection: PUBLIC_PAGE_THEME, keptPalette: null, mounted: true })
      applyThemeSelection(PUBLIC_PAGE_THEME, null, setBaseTheme)
      return
    }
    const keptPalette = storedPalette.read()
    const storedSelection = readStoredSelection()

    store.set({
      selection: storedSelection,
      keptPalette,
      mounted: true,
    })
    applyThemeSelection(storedSelection, keptPalette, setBaseTheme)
    keptSelection.write(storedSelection)
  }, [publicPage, setBaseTheme, store])

  useEffect(() => {
    if (publicPage) return
    const syncStoredTheme = () => {
      const keptPalette = storedPalette.read()
      const storedSelection = readStoredSelection()
      store.set((current) => ({
        ...current,
        selection: storedSelection,
        keptPalette,
      }))
      applyThemeSelection(storedSelection, keptPalette, setBaseTheme)
    }

    window.addEventListener("storage", syncStoredTheme)
    return () => window.removeEventListener("storage", syncStoredTheme)
  }, [publicPage, setBaseTheme, store])

  return (
    <AppThemeContext.Provider value={store}>
      <Suspense fallback={null}>
        <PublicPathWatch onChange={setPublicPage} />
      </Suspense>
      {children}
    </AppThemeContext.Provider>
  )
}

// The pathname is request data: read in the root layout outside a Suspense
// boundary it stops every dynamic route from prerendering, so it is read here
// alone, and renders nothing.
function PublicPathWatch({ onChange }: { onChange: (publicPage: boolean) => void }) {
  const pathname = usePathname()
  useEffect(() => {
    onChange(isPublicPath(pathname ?? ""))
  }, [onChange, pathname])
  return null
}

export function useAppTheme(): AppThemeContextValue {
  const store = useContext(AppThemeContext)
  if (!store) {
    throw new Error("useAppTheme must be used inside AppThemeProvider")
  }
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  )
  return useMemo(
    () => ({
      selection: snapshot.selection,
      customPalette: customPaletteFor(snapshot.keptPalette, snapshot.selection),
      mounted: snapshot.mounted,
      ...store.actions,
    }),
    [snapshot, store],
  )
}
