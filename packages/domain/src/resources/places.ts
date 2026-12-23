// What a warehouse, a depot and an unloading station hold to beside their
// lists (Issue #101): a place a service provider owns names its provider and
// no other does, a yard's opening hours are both times or neither, and a
// station's fractions are a set.
//
// A station serves projects (#759): the projects it names, or every project
// of the company where it names none — the station shared by every project,
// ARC Amager, names none and keeps serving them all. Where a station is
// chosen for a project's work — a route's, a scheme's, an unload's — it
// serves that project, else the choice is refused in `doesNotServe`'s words.

/** What a body whose ownership and provider disagree is told, at the provider. A driver's employment has a sentence of its own (./fleet). */
export const PROVIDER_WITH_PROVIDER_OWNERSHIP = "Name the owning service provider with service-provider ownership and with nothing else"

type Provided = { serviceProviderId?: string | null }

/**
 * The owning provider is named exactly when `owner` says `service-provider`.
 * `owner` is the ownership of a depot or a station, the employment of a
 * driver. A half-seen pair — a patch giving one of the two — is not judged;
 * only the route, which has the stored row, can hold the two together.
 */
export function providerShape(owner: string | undefined, body: Provided): boolean {
  if (owner === undefined || body.serviceProviderId === undefined) return true
  return (owner === "service-provider") === (body.serviceProviderId !== null)
}

/** The same rule as a create body sees it, `owner` being the body's ownership or employment: an absent provider is none. */
export const providerShapeGiven = (owner: string, body: Provided): boolean => providerShape(owner, { serviceProviderId: body.serviceProviderId ?? null })

/** What a body giving one opening time is told, at the closing time. */
export const BOTH_HOURS_OR_NEITHER = "Give both opening and closing time or neither"

/** Both times or neither. A half-seen pair is not judged, which is what a patch gives. */
export function hoursShape(body: { opensAt?: string | null; closesAt?: string | null }): boolean {
  if (body.opensAt === undefined || body.closesAt === undefined) return true
  return (body.opensAt === null) === (body.closesAt === null)
}

/** What a station's set naming a project twice is told. */
export const EACH_PROJECT_ONCE = "Name each project once: the station serves it or it does not"

/** Whether a station naming `projectIds` serves `projectId`: a station that names none serves every project of its company. */
export const servesProject = (projectIds: readonly string[], projectId: string): boolean => projectIds.length === 0 || projectIds.includes(projectId)

/** What naming a station another project's work uses is told (#759): `<station> doesn't serve <project>; <what the rule is, in the caller's words>`. */
export const doesNotServe = (station: string, project: string, rule: string): string => `${station} doesn't serve ${project}; ${rule}`

/** The rule's second half where a route, an ad-hoc one or a scheme's, names where it empties. */
export const ROUTE_STATION_RULE = "a route empties at a station that serves its project"

/** The rule's second half where an unload, the driver's or the office's, names where it was tipped. */
export const UNLOAD_STATION_RULE = "an unload is recorded at a station that serves the route's project"

/** The rule's second half where a bale names the transfer station it was pressed at. */
export const BALE_STATION_RULE = "a bale is pressed at a station that serves its project"

/** The rule's second half where an outbound load names the station it leaves or the one it goes to. */
export const OUTBOUND_STATION_RULE = "a load leaves from and goes to stations that serve its project"
