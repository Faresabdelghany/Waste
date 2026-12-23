// Where a client finds the API and the identity provider (Issue #81): the two
// shapes every surface configures, and how a configured value is read. Which
// variables hold them is each surface's own — the web's `NEXT_PUBLIC_*`
// (apps/web/lib/api/config.ts), the native Driver App's `EXPO_PUBLIC_*`
// (apps/driver/src/config.ts) — since each bundler inlines its own by their
// literal names.

export type ApiConfig = {
  /** The base every request path is appended to; no trailing slash. */
  baseUrl: string
}

export type AuthConfig = {
  /** The Supabase project's origin, no trailing slash. */
  supabaseUrl: string
  /** The project's publishable (anon) key, sent as `apikey`. */
  anonKey: string
}

const trimmed = (value: string | undefined): string | undefined => {
  const text = value?.trim()
  return text === undefined || text === "" ? undefined : text.replace(/\/+$/, "")
}

/** The API a surface calls, a trailing slash dropped; null when none is configured. */
export function apiConfigFrom(baseUrl: string | undefined): ApiConfig | null {
  const base = trimmed(baseUrl)
  return base === undefined ? null : { baseUrl: base }
}

/** The identity provider a surface signs in against, which takes both the project and its key; null without either. */
export function authConfigFrom(supabaseUrl: string | undefined, anonKey: string | undefined): AuthConfig | null {
  const url = trimmed(supabaseUrl)
  const key = anonKey?.trim()
  return url === undefined || !key ? null : { supabaseUrl: url, anonKey: key }
}
