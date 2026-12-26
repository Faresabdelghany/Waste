// A ticket's point (M12 of #293): where fly-tipping lies, which the clearance
// booked for it stands at. The office types it as a map gives it — latitude,
// then longitude, "55.67610, 12.56830" — and reads it back the same way, five
// decimals, about a metre; the wire carries it as a flat GeoJSON point,
// longitude first. A stop at a point is named by it too, and both open in a
// maps app over the same link the Driver App's "Open in Maps" uses.
import type { FlatPoint } from "@waste/contracts/geojson"
import { LATITUDE, LONGITUDE } from "@waste/domain/geo"

import type { BusinessFormField } from "./business-form-types"

/** The form field and submitted value a ticket carries its point under. */
export const TICKET_LOCATION_FIELD = "location"

/** The fact a ticket or a stop shows its point under. */
export const LOCATION_FACT = "Location"

/** What a point that will not read is told. */
export const A_POINT = "Give the point as latitude, longitude, as a map shows it: two numbers with a comma between"

/** What a point's field shows while empty (#767): the order a map gives, never a place of any one project's. */
export const POINT_PLACEHOLDER = "Latitude, longitude"

/** "55.67610, 12.56830": the point as a person reads and types it, latitude first. */
export const pointText = ({ coordinates: [longitude, latitude] }: FlatPoint): string => `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`

/**
 * The point a person typed: null for blank, which is none, and undefined for
 * text that is no point — two numbers, latitude then longitude, each in its
 * range, separated by a comma, a semicolon or spaces.
 */
export function pointFromText(text: string): FlatPoint | null | undefined {
  const trimmed = text.trim()
  if (trimmed === "") return null
  const parts = trimmed.split(/\s*[,;]\s*|\s+/)
  if (parts.length !== 2 || parts.some((part) => !/^[-+]?\d+(\.\d+)?$/.test(part))) return undefined
  const [latitude, longitude] = parts.map(Number)
  if (latitude < LATITUDE.min || latitude > LATITUDE.max || longitude < LONGITUDE.min || longitude > LONGITUDE.max) return undefined
  return { type: "Point", coordinates: [longitude, latitude] }
}

/** The point in a maps app: the search the Driver App's "Open in Maps" opens. */
export const mapsHref = ({ coordinates: [longitude, latitude] }: FlatPoint): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`

/** The ticket's point as its New ticket and Edit ticket forms ask for it. */
export const TICKET_LOCATION: BusinessFormField = {
  id: TICKET_LOCATION_FIELD,
  label: "Location",
  type: "text",
  placeholder: POINT_PLACEHOLDER,
  format: "point",
  description: "Where the case is, as latitude, longitude — fly-tipping's point, which a clearance booked for the ticket drives to. Blank for none.",
}
