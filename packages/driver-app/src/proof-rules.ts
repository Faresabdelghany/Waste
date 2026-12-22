// What a photo is made to fit before the Command Queue holds it (O1 of #290),
// on either surface: a phone's camera takes several megabytes, so the photo is
// drawn again to fit `PHOTO_MAX_EDGE` and encoded as JPEG at the first of
// `PHOTO_QUALITIES` that brings it under the bucket's bound (the domain's
// `PROOF_OBJECT_MAX_BYTES`) — a few hundred kilobytes. How it is drawn and
// encoded is each surface's own: the browser's canvas
// (apps/web/lib/photo-bytes.ts, for an inspection), the phone's image tools
// (apps/driver/src/device/photo.ts).

/** The longest edge a photo is sent with, in pixels. */
export const PHOTO_MAX_EDGE = 1600

/** The JPEG qualities tried in turn, the best first. */
export const PHOTO_QUALITIES = [0.8, 0.6, 0.4] as const

/** A picture's size once it fits within the edge, its proportions kept; one that fits already is not enlarged. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}
