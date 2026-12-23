// The build a `start-route` carries as `appVersion` (ADR-0014): the native
// app's version and build number as the store knows them — "1.0.0 (7)" —
// where the web's is the commit it was deployed from.
export function appVersionOf(version: string | null, build: string | null): string | null {
  if (version === null || version.trim() === "") return null
  return build === null || build.trim() === "" ? version.trim() : `${version.trim()} (${build.trim()})`
}
