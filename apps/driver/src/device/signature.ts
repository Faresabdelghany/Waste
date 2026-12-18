// A signature as the phone makes it (O1 of #290, ADR-0014): the strokes a
// customer drew on the pad, drawn again in plain JavaScript onto a white
// sheet and sent as the PNG the web's canvas makes (apps/web/lib/driver/
// driver-proof-dialogs.tsx) — the same ink, the same paper, the same pen's width — so
// the office reads one kind of signature whichever surface took it. The pad
// on the screen draws the same strokes as vectors; nothing native is
// captured.
import type { ProofBytes } from "@waste/driver-app/commands"

import { grayPng } from "./png"

export type PadPoint = { x: number; y: number }
/** One touch from down to up, in the pad's own points. */
export type Stroke = readonly PadPoint[]
export type PadSize = { width: number; height: number }

/** The pen's width in the pad's points, as the web's pad draws. */
export const PEN_WIDTH = 2.5
/** The ink as the pad draws it on the screen: the web's. */
export const INK_COLOUR = "#111827"
export const PAPER_COLOUR = "#ffffff"
/** The ink's grey on the sheet — what #111827 comes to as one sample — and the paper's. */
const INK = 0x18
const PAPER = 0xff
/** The longest edge a signature is sent with, in pixels: a phone's pad at twice its points, and no more from a tablet's. */
export const SIGNATURE_MAX_EDGE = 1000

/** Whether anything was drawn: a pad touched and left without a move is not a signature, as on the web's pad. */
export const signed = (strokes: readonly Stroke[]): boolean => strokes.some((stroke) => stroke.length > 1)

/** The scale the sheet is drawn at: two pixels a point, less where the pad is wider than the longest edge allows. */
export const sheetScale = ({ width, height }: PadSize): number => Math.min(2, SIGNATURE_MAX_EDGE / Math.max(width, height, 1))

/** The strokes drawn onto a sheet of paper: one grey byte a pixel, edges softened by how much of the pixel the pen covers. */
export function sheetOf(strokes: readonly Stroke[], pad: PadSize): { width: number; height: number; pixels: Uint8Array } {
  const scale = sheetScale(pad)
  const width = Math.max(1, Math.round(pad.width * scale))
  const height = Math.max(1, Math.round(pad.height * scale))
  const pixels = new Uint8Array(width * height).fill(PAPER)
  const radius = (PEN_WIDTH * scale) / 2

  /** Inks every pixel the pen touches between two points; a dot where they are the same. */
  const draw = (ax: number, ay: number, bx: number, by: number) => {
    const reach = radius + 1
    const [left, right] = [Math.max(0, Math.floor(Math.min(ax, bx) - reach)), Math.min(width - 1, Math.ceil(Math.max(ax, bx) + reach))]
    const [top, bottom] = [Math.max(0, Math.floor(Math.min(ay, by) - reach)), Math.min(height - 1, Math.ceil(Math.max(ay, by) + reach))]
    const [dx, dy] = [bx - ax, by - ay]
    const lengthSquared = dx * dx + dy * dy
    for (let y = top; y <= bottom; y += 1) {
      for (let x = left; x <= right; x += 1) {
        // The pixel's centre against the nearest point of the segment.
        const [px, py] = [x + 0.5 - ax, y + 0.5 - ay]
        const along = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSquared))
        const distance = Math.hypot(px - along * dx, py - along * dy)
        const covered = Math.max(0, Math.min(1, radius + 0.5 - distance))
        if (covered === 0) continue
        const shade = Math.round(PAPER - covered * (PAPER - INK))
        const at = y * width + x
        if (shade < pixels[at]!) pixels[at] = shade
      }
    }
  }

  for (const stroke of strokes) {
    const first = stroke[0]
    if (first === undefined) continue
    if (stroke.length === 1) draw(first.x * scale, first.y * scale, first.x * scale, first.y * scale)
    for (let at = 1; at < stroke.length; at += 1) {
      const [from, to] = [stroke[at - 1]!, stroke[at]!]
      draw(from.x * scale, from.y * scale, to.x * scale, to.y * scale)
    }
  }
  return { width, height, pixels }
}

/** The strokes as the signature's bytes: a PNG, as the web's. */
export function signatureOf(strokes: readonly Stroke[], pad: PadSize): ProofBytes {
  const { width, height, pixels } = sheetOf(strokes, pad)
  const file = grayPng(width, height, pixels)
  return { extension: "png", contentType: "image/png", bytes: file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer }
}

/** A stroke as an SVG path's `d`, for the pad to draw what the sheet will hold; a single point is a dot. */
export function pathOf(stroke: Stroke): string {
  const first = stroke[0]
  if (first === undefined) return ""
  const fixed = (value: number) => String(Math.round(value * 10) / 10)
  if (stroke.length === 1) return `M${fixed(first.x)} ${fixed(first.y)}l0.01 0`
  return stroke.map((point, at) => `${at === 0 ? "M" : "L"}${fixed(point.x)} ${fixed(point.y)}`).join("")
}
