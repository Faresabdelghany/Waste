// What the Driver App's map draws of a route: a pin a place, and the road
// between them by whether it is driven, being driven or ahead. Read off the
// same steps as the screen (stop-view.ts), so the two never disagree, and
// apart from the map that draws it.
import type { DriverRoutePath, DriverUnloadingStation } from "@waste/contracts/driver-commands"

import { wentTo, type RouteStep, type UnloadStep } from "./stop-view"

export type Place = readonly [longitude: number, latitude: number]

/** `now` is the stop the driver is going to — a station on the way keeps its truck, and one whose last action was refused is red — `opened` a completed stop they look at again; one that was not collected keeps its own. */
export type PinState = "now" | "opened" | "refused" | "waiting" | "todo" | "unload" | "failed" | "skipped" | "done"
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
const LOUDEST: readonly PinState[] = ["now", "opened", "refused", "waiting", "todo", "unload", "failed", "skipped", "done"]

function stateOf(step: RouteStep, { heading, opened, sending, refused }: MapStates): PinState {
  if (step.kind === "unload") return step.key === opened ? "opened" : step.done ? "done" : "unload"
  if (refused.has(step.key)) return "refused"
  if (step.key === heading) return "now"
  const { status } = step.stop
  if (step.key === opened && status !== "skipped" && status !== "failed") return "opened"
  if (step.done && sending(step.key)) return "waiting"
  if (!step.done) return "todo"
  return status === "skipped" || status === "failed" ? status : "done"
}

const pointOf = (location: { coordinates: readonly number[] } | null): Place | null => (location === null ? null : [location.coordinates[0], location.coordinates[1]])

/** Where a step is; null for a stop with no point. */
export const placeOf = (step: RouteStep, stations: readonly Pick<DriverUnloadingStation, "id" | "location">[]): Place | null =>
  pointOf(step.kind === "stop" ? step.stop.location : (stations.find((station) => station.id === step.unloadingStationId)?.location ?? null))

/** The route's pins, the one that matters most drawn last and so on top: one for a place, whatever stands there. */
export function mapPins(steps: readonly RouteStep[], stations: readonly Pick<DriverUnloadingStation, "id" | "location">[], states: MapStates): MapPin[] {
  const places = new Map<string, MapPin>()
  const loudness = ({ key, state }: MapPin) => LOUDEST.indexOf(key === states.heading ? "now" : key === states.opened ? "opened" : state)
  for (const step of steps) {
    const at = placeOf(step, stations)
    if (at === null) continue
    const pin: MapPin = { key: step.key, at, state: stateOf(step, states), number: step.kind === "stop" ? step.number : null }
    const there = places.get(at.join())
    if (there === undefined || loudness(pin) < loudness(there)) places.set(at.join(), pin)
  }
  return [...places.values()].sort((a, b) => loudness(b) - loudness(a))
}

export type LegState = "done" | "now" | "ahead"
export type MapLeg = { state: LegState; line: readonly Place[] }

/** The road, a leg at a time. Before the start all of it is what is to be driven. Underway a leg is behind the driver once the step it leads to is done, being driven where the driver is heading, and else ahead. Of a route that is over the driver drove as far as the last step they went to, and what was left stays faint. */
export function mapLegs(road: DriverRoutePath | undefined, steps: readonly RouteStep[], heading: string | null, route: "before" | "underway" | "over"): MapLeg[] {
  const last = steps.findLastIndex(wentTo)
  const step = ({ to }: DriverRoutePath["legs"][number]): RouteStep | undefined => {
    if (to?.kind === "pickup") return steps.find((candidate) => candidate.key === to.pickupId)
    if (to?.kind === "unload") return steps.find((candidate): candidate is UnloadStep => candidate.kind === "unload" && candidate.afterPickupId === to.afterPickupId)
    return undefined
  }
  return (road?.legs ?? []).map((leg) => {
    const leads = step(leg)
    const driven = route === "over" ? (leads === undefined ? steps.length - 1 : steps.indexOf(leads)) <= last : leads?.done === true
    const state: LegState = route === "before" ? "now" : driven ? "done" : route === "underway" && leads !== undefined && leads.key === heading ? "now" : "ahead"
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

/** The map as the screen shows it: its size in points, and how much of it is covered at the top and the foot. In the foot's cover there may be an opening at its top, between the buttons that stand over the card. */
export type MapFrame = { width: number; height: number; top: number; bottom: number; opening?: { left: number; right: number; height: number } | null }
export type MapCamera = { center: Place; zoom: number }

/** The world's width in points at zoom 0, as MapLibre draws it. */
const WORLD = 512
/** Clear of every pin's edge, where there is room: a strip of map gives no more than a quarter of itself to each. */
const MARGIN = 44
const clear = (points: number): number => Math.max(1, points - 2 * Math.min(MARGIN, points / 4))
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
  const across = clear(width)
  const down = clear(height - top - bottom)
  const fits = Math.min(across / (Math.max(southEast.x - northWest.x, 1e-12) * WORLD), down / (Math.max(southEast.y - northWest.y, 1e-12) * WORLD))
  const zoom = Math.min(NEAREST_ZOOM, Math.max(0, Math.log2(fits)))
  return lookingAt({ x: (northWest.x + southEast.x) / 2, y: (northWest.y + southEast.y) / 2 }, { x: width / 2, y: (top + height - bottom) / 2 }, zoom, { width, height })
}

type Point = { x: number; y: number }

/** The camera that has a place, as projected, stand at a point of the screen. */
function lookingAt(place: Point, on: Point, zoom: number, { width, height }: Pick<MapFrame, "width" | "height">): MapCamera {
  const points = WORLD * 2 ** zoom
  const x = place.x + (width / 2 - on.x) / points
  const y = place.y + (height / 2 - on.y) / points
  return { center: [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI], zoom }
}

/** Less of the map than this over a tall card is a strip; and as far as the map draws back to have two places in one, a step at a time: the streets are still told apart. */
const STRIP = 200
const FARTHEST_IN_A_STRIP = 13.5
const ZOOM_STEP = 0.25
/** Half of what the place's pin and the vehicle take of the screen, with a hair around them. */
const PIN = 29
const VEHICLE = 23
/** Clear of the screen's sides, as the buttons on the map are. */
const SIDE = 12
/** How far apart the points of a strip are that a pin may stand at. */
const STAND = 6

/** Whether a round thing at a point of the screen is wholly seen: in the strip, or in the opening under it. */
function seen({ x, y }: Point, radius: number, { width, height, top, bottom, opening }: MapFrame): boolean {
  if (x < radius + SIDE || x > width - radius - SIDE || y < top + radius) return false
  const strip = height - bottom
  if (y <= strip - radius) return true
  return opening != null && y <= strip + opening.height - radius && x >= opening.left + radius && x <= opening.right - radius
}

/** Where in a strip the pin of a place can stand, the nearest to its middle first. */
function standsIn(frame: MapFrame): Point[] {
  const { width, height, top, bottom, opening } = frame
  const middle = { x: width / 2, y: (top + height - bottom) / 2 }
  const stands: Point[] = []
  for (let x = middle.x % STAND; x <= width; x += STAND) for (let y = top; y <= height - bottom + (opening?.height ?? 0); y += STAND) if (seen({ x, y }, PIN, frame)) stands.push({ x, y })
  const off = ({ x, y }: Point) => Math.hypot(x - middle.x, y - middle.y)
  return stands.sort((a, b) => off(a) - off(b))
}

/**
 * Where the map looks as the driver goes to a place: at it and the vehicle.
 * A tall card leaves a strip of map, where the two stand wherever both are
 * wholly seen, as near as that lets the map be; the place alone where nothing
 * does. The zoom goes by steps and the place by a grid, so that the map stands
 * still while the vehicle moves on it. A place the driver only looks at again
 * is not where they are going: a vehicle far from it is left out.
 */
export function cameraTo(at: Place, vehicle: Place | null, frame: MapFrame, going = true): MapCamera | null {
  if (frame.height - frame.top - frame.bottom >= STRIP) {
    const both = vehicle === null ? null : cameraOn([at, vehicle], frame)
    return both !== null && (going || both.zoom >= FARTHEST_IN_A_STRIP) ? both : cameraOn([at], frame)
  }
  const stands = standsIn(frame)
  if (stands.length === 0) return cameraOn([at], frame)
  const place = projected(at)
  if (vehicle !== null) {
    const there = projected(vehicle)
    for (let zoom = NEAREST_ZOOM; zoom >= FARTHEST_IN_A_STRIP; zoom -= ZOOM_STEP) {
      const points = WORLD * 2 ** zoom
      const stand = stands.find(({ x, y }) => seen({ x: x + (there.x - place.x) * points, y: y + (there.y - place.y) * points }, VEHICLE, frame))
      if (stand !== undefined) return lookingAt(place, stand, zoom, frame)
    }
  }
  return lookingAt(place, stands[0], NEAREST_ZOOM, frame)
}

/** Where the map looks for the whole route. Over a strip it stays as near as under a lower card, and the route's far end goes beneath the card, which lists its stops. */
export function cameraOver(places: readonly Place[], frame: MapFrame): MapCamera | null {
  return cameraOn(places, { ...frame, bottom: Math.max(0, Math.min(frame.bottom, frame.height - frame.top - STRIP)) })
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
