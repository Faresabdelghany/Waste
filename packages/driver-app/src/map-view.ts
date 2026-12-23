// What the Driver App's map draws of a route: a pin a place, and the road
// between them by whether it is driven, being driven or ahead. Read off the
// same steps as the screen (stop-view.ts), so the two never disagree, and
// apart from the map that draws it.
import type { DriverRoutePath, DriverUnloadingStation } from "@waste/contracts/driver-commands"

import type { RouteStep, UnloadStep } from "./stop-view"

export type Place = readonly [longitude: number, latitude: number]

/** `now` is where the driver is going, `opened` a closed stop they look at again. */
export type PinState = "now" | "opened" | "refused" | "waiting" | "todo" | "unload" | "skipped" | "done"
export type MapPin = { key: string; at: Place; state: PinState; /** A stop still to do by its number. */ number: number | null }

export type MapStates = {
  /** Where the driver is going: the open step on the screen, else the next one to do. */
  heading: string | null
  /** A closed step on the screen, looked at again. */
  opened: string | null
  /** A stop whose outcome waits to be sent, and one whose last action was refused. */
  sending: (pickupId: string) => boolean
  refused: ReadonlySet<string>
}

/** The first of these stands for a place several stops share. */
const LOUDEST: readonly PinState[] = ["now", "opened", "refused", "waiting", "todo", "unload", "skipped", "done"]

function stateOf(step: RouteStep, { heading, opened, sending, refused }: MapStates): PinState {
  if (step.key === heading) return "now"
  if (step.key === opened) return "opened"
  if (step.kind === "unload") return step.done ? "done" : "unload"
  if (refused.has(step.key)) return "refused"
  if (step.done && sending(step.key)) return "waiting"
  if (!step.done) return "todo"
  return step.stop.status === "completed" ? "done" : "skipped"
}

const pointOf = (location: { coordinates: readonly number[] } | null): Place | null => (location === null ? null : [location.coordinates[0], location.coordinates[1]])

/** The route's pins, the one that matters most drawn last and so on top: one for a place, whatever stands there. */
export function mapPins(steps: readonly RouteStep[], stations: readonly Pick<DriverUnloadingStation, "id" | "location">[], states: MapStates): MapPin[] {
  const places = new Map<string, MapPin>()
  for (const step of steps) {
    const at = pointOf(step.kind === "stop" ? step.stop.location : (stations.find((station) => station.id === step.unloadingStationId)?.location ?? null))
    if (at === null) continue
    const pin: MapPin = { key: step.key, at, state: stateOf(step, states), number: step.kind === "stop" ? step.number : null }
    const there = places.get(at.join())
    if (there === undefined || LOUDEST.indexOf(pin.state) < LOUDEST.indexOf(there.state)) places.set(at.join(), pin)
  }
  return [...places.values()].sort((a, b) => LOUDEST.indexOf(b.state) - LOUDEST.indexOf(a.state))
}

export type LegState = "done" | "now" | "ahead"
export type MapLeg = { state: LegState; line: readonly Place[] }

/** The road, a leg at a time: behind the driver once the step it leads to is done, being driven where the driver is heading, and ahead. `over` is a route ended: nothing of it is ahead any more. */
export function mapLegs(road: DriverRoutePath | undefined, steps: readonly RouteStep[], heading: string | null, over: boolean): MapLeg[] {
  const step = ({ to }: DriverRoutePath["legs"][number]): RouteStep | undefined => {
    if (to?.kind === "pickup") return steps.find((candidate) => candidate.key === to.pickupId)
    if (to?.kind === "unload") return steps.find((candidate): candidate is UnloadStep => candidate.kind === "unload" && candidate.afterPickupId === to.afterPickupId)
    return undefined
  }
  return (road?.legs ?? []).map((leg) => {
    const leads = step(leg)
    const state: LegState = over || leads?.done === true ? "done" : leads !== undefined && leads.key === heading ? "now" : "ahead"
    return { state, line: leg.path.coordinates.map(([longitude, latitude]) => [longitude, latitude] as const) }
  })
}

export type Bounds = readonly [west: number, south: number, east: number, north: number]

/** The box that holds every place, or null for none. */
export function boundsOf(places: readonly Place[]): Bounds | null {
  if (places.length === 0) return null
  const longitudes = places.map(([longitude]) => longitude)
  const latitudes = places.map(([, latitude]) => latitude)
  return [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)]
}

/** The map as the screen shows it: its size in points, and how much of it is covered at the top and the foot. */
export type MapFrame = { width: number; height: number; top: number; bottom: number }
export type MapCamera = { center: Place; zoom: number }

/** The world's width in points at zoom 0, as MapLibre draws it. */
const WORLD = 512
/** Clear of every pin's edge. */
const MARGIN = 44
/** As near as the map goes by itself: the street, and the ones that lead to it. */
export const NEAREST_ZOOM = 16

const projected = ([longitude, latitude]: Place): { x: number; y: number } => {
  const sine = Math.sin((latitude * Math.PI) / 180)
  return { x: (longitude + 180) / 360, y: 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI) }
}

/** Where the map looks so that every one of the places is in the part of it no card covers, no nearer than `NEAREST_ZOOM`; null with no place to look at. */
export function cameraOn(places: readonly Place[], { width, height, top, bottom }: MapFrame): MapCamera | null {
  const box = boundsOf(places)
  if (box === null) return null
  const northWest = projected([box[0], box[3]])
  const southEast = projected([box[2], box[1]])
  const across = Math.max(1, width - 2 * MARGIN)
  const down = Math.max(1, height - top - bottom - 2 * MARGIN)
  const fits = Math.min(across / (Math.max(southEast.x - northWest.x, 1e-12) * WORLD), down / (Math.max(southEast.y - northWest.y, 1e-12) * WORLD))
  const zoom = Math.min(NEAREST_ZOOM, Math.max(0, Math.log2(fits)))
  // The middle of the screen stands below the middle of what is seen by half of what the card covers more than the bar.
  const y = (northWest.y + southEast.y) / 2 + (bottom - top) / 2 / (WORLD * 2 ** zoom)
  return { center: [((northWest.x + southEast.x) / 2) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI], zoom }
}

/** How far off the road, in metres, the vehicle may be and still be on it. */
const ON_THE_ROAD_M = 150
const METRES_A_DEGREE = 111_320

/** The legs as far as the vehicle has come: the one being driven is behind it up to where it is, where it is on that road at all. */
export function legsFrom(legs: readonly MapLeg[], vehicle: Place | null): readonly MapLeg[] {
  const index = legs.findIndex((leg) => leg.state === "now")
  if (vehicle === null || index === -1) return legs
  const { line } = legs[index]
  const shrink = Math.cos((vehicle[1] * Math.PI) / 180)
  let nearest: { after: number; metres: number } | null = null
  for (let after = 0; after < line.length - 1; after += 1) {
    const [from, to] = [line[after], line[after + 1]].map(([longitude, latitude]) => [(longitude - vehicle[0]) * shrink, latitude - vehicle[1]])
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
    const length = dx * dx + dy * dy
    const along = length === 0 ? 0 : Math.min(1, Math.max(0, -(from[0] * dx + from[1] * dy) / length))
    const metres = Math.hypot(from[0] + along * dx, from[1] + along * dy) * METRES_A_DEGREE
    if (nearest === null || metres < nearest.metres) nearest = { after, metres }
  }
  if (nearest === null || nearest.metres > ON_THE_ROAD_M) return legs
  return [
    ...legs.slice(0, index),
    { state: "done", line: [...line.slice(0, nearest.after + 1), vehicle] },
    { state: "now", line: [vehicle, ...line.slice(nearest.after + 1)] },
    ...legs.slice(index + 1),
  ]
}
