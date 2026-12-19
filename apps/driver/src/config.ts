// Where the native Driver App finds the API and the identity provider
// (ADR-0014). Three public variables, inlined into the bundle by Expo at
// build time, which is why each is read by its literal name and never through
// a computed key:
//
//   EXPO_PUBLIC_WASTE_API_URL      — the API's own origin
//                                    (`https://api.example.com`): a phone
//                                    calls it directly, with no proxy and no
//                                    CORS between them;
//   EXPO_PUBLIC_SUPABASE_URL and
//   EXPO_PUBLIC_SUPABASE_ANON_KEY  — the Supabase project whose Auth signs
//                                    the tokens the API verifies, and its
//                                    publishable key, safe in an app: it
//                                    opens nothing by itself (ADR-0001).
//
// A build with none of them still opens: the sign-in screen says the app is
// not connected to an API, and never shows a demo stop. The fourth,
// EXPO_PUBLIC_DRIVER_STOP_PHOTOS, is the deployment's setting the web reads
// as NEXT_PUBLIC_DRIVER_STOP_PHOTOS: a photo of any stop, off unless `true`.
import { apiConfigFrom, authConfigFrom, type ApiConfig, type AuthConfig } from "@waste/client/config"

export type { ApiConfig, AuthConfig }

type Env = Readonly<Record<string, string | undefined>>

export function apiConfigOf(env: Env): ApiConfig | null {
  return apiConfigFrom(env.EXPO_PUBLIC_WASTE_API_URL)
}

export function authConfigOf(env: Env): AuthConfig | null {
  return authConfigFrom(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_ANON_KEY)
}

export function stopPhotosOf(env: Env): boolean {
  return env.EXPO_PUBLIC_DRIVER_STOP_PHOTOS?.trim() === "true"
}

// The literal reads Expo inlines.
const PUBLIC_ENV: Env = {
  EXPO_PUBLIC_WASTE_API_URL: process.env.EXPO_PUBLIC_WASTE_API_URL,
  EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  EXPO_PUBLIC_DRIVER_STOP_PHOTOS: process.env.EXPO_PUBLIC_DRIVER_STOP_PHOTOS,
}

export const API_CONFIG: ApiConfig | null = apiConfigOf(PUBLIC_ENV)
export const AUTH_CONFIG: AuthConfig | null = authConfigOf(PUBLIC_ENV)

/** Whether any stop offers a photo of its own, not only with an exception. */
export const STOP_PHOTOS: boolean = stopPhotosOf(PUBLIC_ENV)
