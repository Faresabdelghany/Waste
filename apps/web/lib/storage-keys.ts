/**
 * The browser-storage keys the working-name rename touched (2026-09-24: the
 * `wastehero…` prefix became `waste…`, the name the `@waste/*` namespace and
 * the repository already carry), each beside the key or keys it replaced.
 * Keys that never carried the old name are not listed and do not need this
 * module: next-themes writes its own `theme`.
 *
 * The rename lives in this module alone. A store imports its key constant and
 * reads through `readPersisted`, which returns the value under the current
 * key or, when the browser holds none, moves the first legacy key that has
 * one across and returns that. Nothing is dropped — state persisted under the
 * old name survives the rename — and the move is idempotent, so the next read
 * finds the current key. Writes always go to the current key, so no store
 * needs to know a legacy key exists.
 *
 * The retired key strings are spelled in `LEGACY_STORAGE_KEYS` and nowhere
 * else: the one reader that cannot import this module at run time, the inline
 * theme bootstrap script, interpolates `persistedKeys()` and
 * `READ_PERSISTED_SOURCE` into its source.
 */

/** Records created and edited in the workspace shell, merged over fixtures. */
export const BUSINESS_RECORDS_STORAGE_KEY = "waste-business-records-v1"

/** Routes pinned to a persona's sidebar, by scope. */
export const ACTIVE_ROUTES_STORAGE_KEY = "waste-active-routes-v1"

/** The planning map's chosen base map. */
export const BASE_MAP_STORAGE_KEY = "waste-map-planning-base-map-v1"

/**
 * Retired by #173: the road geometry the maps kept from the public OSRM demo
 * server. Nothing reads it any more — the roads are the API's — and the road
 * hooks remove it, and its legacy name, on sight, so a road the demo server
 * answered is never shown under another provider's attribution.
 */
export const ROAD_GEOMETRY_STORAGE_KEY = "waste-map-road-geometry-v1"

/** The planning map's named saved selections. */
export const SAVED_SELECTIONS_STORAGE_KEY = "waste-map-selections-v1"

/** The Settings dialog's control values. */
export const SETTINGS_STORAGE_KEY = "waste.settings.v1"

/** The asset-management settings store. */
export const ASSET_MANAGEMENT_STORAGE_KEY = "waste.asset-management.v1"

/** The API session's tab-shared half: the Supabase access token, its expiry, the e-mail and the user id the server-backed record store calls the API as (Issue #81). Never carried a legacy name. */
export const API_SESSION_STORAGE_KEY = "waste.api-session.v1"

/** The API session's tab-scoped half, in sessionStorage: the refresh token, the one long-lived credential (Issue #81; api-session-store.tsx says why it is kept apart). Never carried a legacy name. */
export const API_REFRESH_TOKEN_STORAGE_KEY = "waste.api-session.refresh-token.v1"

/** The recycling centre a phone checks visitors in at, as `{ projectId, siteId }` (#393, components/waste/check-in/): remembered per device, so an attendant picks the site once. Never carried a legacy name. */
export const CHECK_IN_SITE_STORAGE_KEY = "waste.check-in.site.v1"

/** That this phone's driver dismissed the Driver App's install hint on its start screen (#145, components/waste/driver/driver-install-hint.tsx), as `true`. Never carried a legacy name. */
export const DRIVER_INSTALL_HINT_STORAGE_KEY = "waste.driver.install-hint.v1"

/** The Driver App's Command Queue, an IndexedDB database with two stores, the installation id and the queue (Issue #145, @waste/driver-app/command-queue, which names it). Never carried a legacy name. */
export { COMMAND_QUEUE_DATABASE as DRIVER_COMMAND_QUEUE_DATABASE } from "@waste/driver-app/command-queue"

/** The Driver App's display cache (O25 of #290): the door's last answers per login, an IndexedDB database with one store (@waste/driver-app/read-snapshot, which names it). Never carried a legacy name. */
export { READ_SNAPSHOT_DATABASE as DRIVER_READ_SNAPSHOT_DATABASE } from "@waste/driver-app/read-snapshot"

/** The project the office's sidebar switcher narrows the lists to, as `{ userId, projectId }` per login (lib/data/project-choice.ts); none kept is every project. Never carried a legacy name. */
export const PROJECT_CHOICE_STORAGE_KEY = "waste.project-choice.v1"

/** The selected app theme (a preset id or "custom"). */
export const APP_THEME_SELECTION_STORAGE_KEY = "waste.theme.selection.v1"

/** The custom theme palette, read when the selection is "custom". */
export const CUSTOM_THEME_STORAGE_KEY = "waste.theme.custom.v1"

/**
 * Current key → the keys it used to be written under, oldest state last: the
 * first key that holds a value wins, so a browser carrying two generations of
 * one store reads the newer one. Whatever comes back still goes through the
 * store's own shape migration — `waste-active-routes-v1` has two legacy keys
 * holding two different shapes, and `components/platform/active-routes-store.tsx`
 * recognises both.
 */
export const LEGACY_STORAGE_KEYS: Readonly<
  Record<string, readonly string[]>
> = {
  [BUSINESS_RECORDS_STORAGE_KEY]: ["wastehero-business-records-v1"],
  // Newest state first, as everywhere in this map. The service provider's
  // pins shipped first, as a bare route-id list under a key of their own —
  // the last entry here; the operator scope then moved both scopes into one
  // object, under the key listed before it.
  [ACTIVE_ROUTES_STORAGE_KEY]: [
    "wastehero-active-routes-v1",
    "wastehero-contractor-active-routes-v1",
  ],
  [BASE_MAP_STORAGE_KEY]: ["wastehero-map-planning-base-map-v1"],
  [ROAD_GEOMETRY_STORAGE_KEY]: ["wastehero-map-road-geometry-v1"],
  [SAVED_SELECTIONS_STORAGE_KEY]: ["wastehero-map-selections-v1"],
  [SETTINGS_STORAGE_KEY]: ["wastehero.settings.v1"],
  [ASSET_MANAGEMENT_STORAGE_KEY]: ["wastehero.asset-management.v1"],
  [APP_THEME_SELECTION_STORAGE_KEY]: ["wastehero.theme.selection.v1"],
  [CUSTOM_THEME_STORAGE_KEY]: ["wastehero.theme.custom.v1"],
}

/**
 * The keys born after the rename, which never carried the old name and so
 * have no legacy key to read through. Listed on purpose: the test that holds
 * every key constant to a `LEGACY_STORAGE_KEYS` entry accepts a key here
 * instead, so a key added without deciding either way still fails it.
 */
export const STORAGE_KEYS_WITHOUT_A_LEGACY_NAME: readonly string[] = [API_SESSION_STORAGE_KEY, API_REFRESH_TOKEN_STORAGE_KEY, CHECK_IN_SITE_STORAGE_KEY, DRIVER_INSTALL_HINT_STORAGE_KEY, PROJECT_CHOICE_STORAGE_KEY]

/**
 * The keys to try for one store, current first. `readPersisted` walks this
 * list; the theme bootstrap script, which runs as inline source before any
 * module loads, interpolates it and walks it the same way.
 */
export function persistedKeys(key: string): readonly string[] {
  return [key, ...legacyKeys(key)]
}

function legacyKeys(key: string): readonly string[] {
  return Object.prototype.hasOwnProperty.call(LEGACY_STORAGE_KEYS, key)
    ? LEGACY_STORAGE_KEYS[key]
    : []
}

/**
 * The value a store persisted, whichever generation of the key holds it.
 *
 * The current key wins. Otherwise the legacy keys are read in order and the
 * first value found is moved to the current key (written there, removed from
 * the legacy key) and returned, so the fallback costs one read per store and
 * only until the browser has been through it once. A storage that refuses
 * reads or writes — private mode, a blocked or full store — never fails the
 * caller: the value is still returned and the move is retried next time.
 */
export function readPersisted(
  storage: Storage | null | undefined,
  key: string,
): string | null {
  if (!storage) return null
  try {
    const current = storage.getItem(key)
    if (current !== null) return current
  } catch {
    return null
  }
  for (const legacyKey of legacyKeys(key)) {
    let value: string | null = null
    try {
      value = storage.getItem(legacyKey)
    } catch {
      return null
    }
    if (value === null) continue
    try {
      storage.setItem(key, value)
      storage.removeItem(legacyKey)
    } catch {
      // Keep the value: a store that cannot be written to is still readable,
      // and the move happens on the first load that can write.
    }
    return value
  }
  return null
}

/**
 * `readPersisted` as source text, for the inline theme bootstrap script: it
 * runs before any module has loaded and so cannot call the function above,
 * and it must not read a legacy key without moving it, or the provider that
 * hydrates after it would find nothing and flash the default theme.
 *
 * The semantics are the function's: the current key (`keys[0]`) wins, the
 * legacy keys are tried in order, and the first value found is moved across
 * and returned — with the move in its own `try`, so a storage that refuses
 * writes still hands the value back instead of throwing out of the script's
 * one outer `try` and leaving the page unthemed.
 * `lib/__tests__/storage-keys.test.ts` evaluates this string against the same
 * stub the function is tested with.
 */
export const READ_PERSISTED_SOURCE = `(keys) => {
  for (const key of keys) {
    const value = localStorage.getItem(key);
    if (value === null) continue;
    if (key !== keys[0]) {
      try {
        localStorage.setItem(keys[0], value);
        localStorage.removeItem(key);
      } catch {}
    }
    return value;
  }
  return null;
}`
