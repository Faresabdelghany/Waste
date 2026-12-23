// The route on a map (ADR-0014), drawn by MapLibre in the design system's
// charcoal over OpenFreeMap's tiles, which ask for no key: the road the
// active Plan measured, a pin a place, and the vehicle. What is drawn is read
// off the route by @waste/driver-app/map-view; this only draws it, and keeps
// the part no card covers on where the driver is going. With no signal the
// tiles seen before are drawn from the phone's own cache, and the line and
// the pins stand on plain ground where there are none.
//
// OpenStreetMap's licence asks to be named: the map's own button does.
import { useEffect, useMemo, useRef, useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { Camera, GeoJSONSource, Layer, Map, Marker, type CameraRef, type StyleSpecification } from "@maplibre/maplibre-react-native"
import type { FeatureCollection, LineString } from "geojson"
import { Check, CloudArrowUp, NavigationArrow, SkipForward, Truck, X } from "phosphor-react-native"

import { cameraOn, legsFrom, NEAREST_ZOOM, type LegState, type MapLeg, type MapPin, type PinState, type Place } from "@waste/driver-app/map-view"

import { useVehicle } from "../providers/phone-provider"
import type { Covered } from "./drive"
import type { Icon } from "./kit"
import { useReducedMotion } from "./motion"
import { ON_ACCENT, TYPE, useTheme, type Theme } from "./theme"

const TILES = "https://tiles.openfreemap.org/planet"
const MOVES_MS = 700

/** A road's width by zoom: the design's at street level, a hair from afar. */
const roadWidth = (far: number, street: number, near: number): ["interpolate", ["exponential", number], ["zoom"], ...number[]] => ["interpolate", ["exponential", 1.4], ["zoom"], 10, far, 16, street, 19, near]

/** Ground, water, the green and built-up blocks and the roads, and no words: the address is on the card. */
const styleOf = ({ map }: Theme): StyleSpecification => ({
  version: 8,
  sources: { map: { type: "vector", url: TILES } },
  layers: [
    { id: "ground", type: "background", paint: { "background-color": map.ground } },
    { id: "green", type: "fill", source: "map", "source-layer": "landcover", filter: ["in", ["get", "class"], ["literal", ["wood", "grass"]]], paint: { "fill-color": map.block } },
    { id: "park", type: "fill", source: "map", "source-layer": "park", paint: { "fill-color": map.block } },
    { id: "water", type: "fill", source: "map", "source-layer": "water", paint: { "fill-color": map.water } },
    { id: "stream", type: "line", source: "map", "source-layer": "waterway", paint: { "line-color": map.water, "line-width": 3 } },
    { id: "building", type: "fill", source: "map", "source-layer": "building", minzoom: 14, paint: { "fill-color": map.block } },
    {
      id: "minor",
      type: "line",
      source: "map",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["minor", "service", "track"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": map.road, "line-opacity": 0.6, "line-width": roadWidth(0.2, 3, 10) },
    },
    {
      id: "major",
      type: "line",
      source: "map",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": map.road, "line-width": roadWidth(1, 7, 20) },
    },
  ],
})

/** Each part of the road, the later ones over the earlier. */
const LINES: readonly { state: LegState; width: number; opacity: number }[] = [
  { state: "ahead", width: 6, opacity: 0.45 },
  { state: "done", width: 7, opacity: 1 },
  { state: "now", width: 8, opacity: 1 },
]

const featuresOf = (legs: readonly MapLeg[], state: LegState): FeatureCollection<LineString> => ({
  type: "FeatureCollection",
  features: legs.flatMap((leg) => (leg.state === state && leg.line.length > 1 ? [{ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: leg.line.map((place) => [...place]) } }] : [])),
})

export type RouteMapProps = {
  pins: readonly MapPin[]
  legs: readonly MapLeg[]
  /** The place the driver is going to or looking at, which stays in sight with the vehicle; null shows the whole route. */
  at: Place | null
  /** Another place, or another view of the route: the map goes back to it from wherever it was dragged. */
  viewKey: string
  /** Counts the presses of Centre on me. */
  centred: number
  covered: Covered
}

export function RouteMap({ pins, legs, at, viewKey, centred, covered }: RouteMapProps) {
  const theme = useTheme()
  const reduced = useReducedMotion()
  const vehicle = useVehicle()
  const camera = useRef<CameraRef>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  // What the map keeps in sight: the view, the vehicle after Centre on me, or nothing once a finger has moved it.
  const [follows, setFollows] = useState<{ what: "view" | "vehicle" | "nothing"; viewKey: string; centred: number }>({ what: "view", viewKey, centred })
  if (follows.viewKey !== viewKey || follows.centred !== centred) setFollows({ what: follows.centred === centred ? "view" : "vehicle", viewKey, centred })

  const style = useMemo(() => styleOf(theme), [theme])
  const here = vehicle?.location ?? null
  const near = follows.what === "vehicle" ? (here ?? at) : null
  const places = near !== null ? [near] : at === null ? pins.map((pin) => pin.at) : here === null ? [at] : [at, here]
  const look = cameraOn(places, { ...size, ...covered })
  const [longitude, latitude] = look?.center ?? [0, 0]
  const zoom = look?.zoom ?? NEAREST_ZOOM
  const ready = size.height > 0 && covered.bottom > 0 && look !== null
  const moves = ready && follows.what !== "nothing"
  useEffect(() => {
    if (moves) camera.current?.easeTo({ center: [longitude, latitude], zoom, duration: reduced ? 0 : MOVES_MS })
  }, [moves, longitude, latitude, zoom, reduced])

  const road = legsFrom(legs, here)
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Map of the route" style={styles.fill} onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}>
      {!ready ? null : (
        <Map
          style={styles.fill}
          mapStyle={style}
          logo={false}
          compass={false}
          touchRotate={false}
          touchPitch={false}
          tintColor={theme.map.done}
          attributionPosition={{ top: covered.top + 4, left: 14 }}
          onRegionWillChange={({ nativeEvent }) => {
            if (nativeEvent.userInteraction) setFollows((now) => ({ ...now, what: "nothing" }))
          }}
        >
          <Camera ref={camera} initialViewState={{ center: [longitude, latitude], zoom }} maxZoom={19} />
          {LINES.map(({ state, width: wide, opacity }) => (
            <GeoJSONSource key={state} id={`road-${state}`} data={featuresOf(road, state)}>
              <Layer id={`road-${state}-line`} type="line" layout={{ "line-cap": "round", "line-join": "round" }} paint={{ "line-color": state === "done" ? theme.map.done : theme.accent, "line-width": wide, "line-opacity": opacity }} />
            </GeoJSONSource>
          ))}
          {pins.map((pin) => (
            // A pin is another where its state is: the view it is drawn from is not made over.
            <Marker key={`${pin.key}-${pin.state}`} lngLat={[...pin.at]}>
              <Pin pin={pin} theme={theme} />
            </Marker>
          ))}
          {here === null ? null : (
            <Marker key="vehicle" lngLat={[...here]}>
              <Vehicle headingDeg={vehicle?.headingDeg ?? null} theme={theme} />
            </Marker>
          )}
        </Map>
      )}
    </View>
  )
}

/** A pin's radius, by how much it matters. */
const RADIUS: Readonly<Record<PinState, number>> = { now: 25, opened: 25, refused: 17, waiting: 17, todo: 17, unload: 17, skipped: 17, done: 11 }
const GLYPHS: Partial<Record<PinState, Icon>> = { opened: Check, refused: X, waiting: CloudArrowUp, unload: Truck, skipped: SkipForward, done: Check }
/** What a place is drawn as where its step has no number: the station the vehicle is going to. */
const UNNUMBERED: Icon = Truck

function Pin({ pin: { state, number }, theme }: { pin: MapPin; theme: Theme }) {
  const large = RADIUS[state] === 25
  const fill = { now: theme.accent, opened: ON_ACCENT, refused: theme.refusedFill, waiting: "#ffffff", todo: "#ffffff", unload: ON_ACCENT, skipped: "#ffffff", done: theme.map.done }[state]
  const ink = state === "opened" || state === "refused" || state === "unload" ? "#ffffff" : ON_ACCENT
  const ring = state === "todo" || state === "waiting" || state === "skipped" || state === "done" ? theme.map.ground : "#ffffff"
  const size = 2 * RADIUS[state] + (large ? 4 : 3)
  const Glyph = GLYPHS[state] ?? (number === null ? UNNUMBERED : null)
  return (
    <View style={[styles.pin, { width: size, height: size, backgroundColor: fill, borderColor: ring, borderWidth: large ? 4 : 3 }]}>
      {Glyph === null ? <Text style={[TYPE.heading, styles.number, { color: ink }, large ? styles.numberLarge : null]}>{number}</Text> : <Glyph size={large ? 26 : state === "done" ? 14 : 20} color={ink} weight="bold" />}
    </View>
  )
}

function Vehicle({ headingDeg, theme }: { headingDeg: number | null; theme: Theme }) {
  return (
    <View style={[styles.pin, styles.vehicle, { borderColor: theme.accent }]}>
      {/* The arrow is drawn pointing north-west. */}
      <View style={{ transform: [{ rotate: `${(headingDeg ?? 0) + 45}deg` }] }}>
        <NavigationArrow size={18} color={ON_ACCENT} weight="fill" />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pin: { alignItems: "center", justifyContent: "center", borderRadius: 999 },
  vehicle: { width: 42, height: 42, borderWidth: 4, backgroundColor: "#ffffff" },
  number: { fontWeight: "700", fontSize: 17, lineHeight: 21 },
  numberLarge: { fontSize: 23, lineHeight: 28 },
})
