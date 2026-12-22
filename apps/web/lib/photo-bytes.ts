// A photo's bytes as an inspection sends them (M23 of #293), under the rules
// the Driver App's photos follow: drawn again to fit 1600 px and encoded as
// JPEG, never more than the bucket takes (the domain's
// `PROOF_OBJECT_MAX_BYTES`). The browser decodes and draws; nothing here reads
// the picture.
import { PROOF_OBJECT_MAX_BYTES } from "@waste/domain/storage-objects"

import type { ProofBytes } from "@waste/driver-app/commands"
import { fitWithin, PHOTO_MAX_EDGE, PHOTO_QUALITIES } from "@waste/driver-app/proof-rules"

const encoded = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob === null ? reject(new Error("This phone could not encode the picture")) : resolve(blob)), type, quality)
  })

/** A photo the camera or the gallery handed over, drawn to fit and encoded as JPEG; throws a sentence for the screen where it cannot be read or will not fit. */
export async function photoOf(file: Blob): Promise<ProofBytes> {
  let bitmap: ImageBitmap
  try {
    // The photo's own orientation is applied by default, which a camera records rather than turning the pixels; an older Safari refuses the option that names it.
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error("This photo could not be read; take another")
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, PHOTO_MAX_EDGE)
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")
    if (context === null) throw new Error("This phone could not draw the photo")
    context.drawImage(bitmap, 0, 0, width, height)
    for (const quality of PHOTO_QUALITIES) {
      const blob = await encoded(canvas, "image/jpeg", quality)
      if (blob.size <= PROOF_OBJECT_MAX_BYTES) return { extension: "jpg", contentType: "image/jpeg", bytes: await blob.arrayBuffer() }
    }
    throw new Error("This photo is too large to send; take another")
  } finally {
    bitmap.close()
  }
}
