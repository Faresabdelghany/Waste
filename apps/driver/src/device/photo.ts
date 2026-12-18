// A photo as the phone makes it before the Command Queue holds it (O1 of
// #290, ADR-0014): what the camera took, drawn again to fit and encoded as
// JPEG at the first quality that brings it under the bucket's bound — the
// web's rule (@waste/driver-app/proof-rules), by the phone's own image tools
// (photo-tools.ts) in place of a canvas.
import { PROOF_OBJECT_MAX_BYTES } from "@waste/domain/storage-objects"

import type { ProofBytes } from "@waste/driver-app/commands"
import { fitWithin, PHOTO_MAX_EDGE, PHOTO_QUALITIES } from "@waste/driver-app/proof-rules"

import { bytesOfBase64 } from "./base64"

/** A picture the camera handed over: where its file is and its size in pixels. */
export type TakenPhoto = { uri: string; width: number; height: number }

/** The picture drawn again at a size and encoded as JPEG at a quality, as base64. */
export type EncodePhoto = (photo: TakenPhoto, size: { width: number; height: number }, quality: number) => Promise<string>

/** The photo's bytes as they are sent; throws a sentence for the screen where it cannot be read or will not fit. */
export async function photoOf(photo: TakenPhoto, encode: EncodePhoto): Promise<ProofBytes> {
  if (!(photo.width > 0) || !(photo.height > 0)) throw new Error("This photo could not be read; take another")
  const size = fitWithin(photo.width, photo.height, PHOTO_MAX_EDGE)
  for (const quality of PHOTO_QUALITIES) {
    let bytes: Uint8Array | null
    try {
      bytes = bytesOfBase64(await encode(photo, size, quality))
    } catch {
      throw new Error("This photo could not be read; take another")
    }
    if (bytes === null || bytes.length === 0) throw new Error("This photo could not be read; take another")
    if (bytes.length <= PROOF_OBJECT_MAX_BYTES) return { extension: "jpg", contentType: "image/jpeg", bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }
  }
  throw new Error("This photo is too large to send; take another")
}
