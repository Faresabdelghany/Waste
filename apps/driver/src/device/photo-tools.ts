// The phone's image tools behind photo.ts (ADR-0014): what the app's camera
// page took is drawn again to fit and encoded by the system's own image code
// (expo-image-manipulator). The picture is never saved to the photo library
// and never read from it.
import { ImageManipulator, SaveFormat } from "expo-image-manipulator"

import type { ProofBytes } from "@waste/driver-app/commands"

import { photoOf, type EncodePhoto, type TakenPhoto } from "./photo"

const encode: EncodePhoto = async (photo, size, quality) => {
  const context = ImageManipulator.manipulate(photo.uri)
  // The longer edge is named and the other follows, so the proportions are the picture's own.
  context.resize(size.width >= size.height ? { width: size.width } : { height: size.height })
  try {
    const image = await context.renderAsync()
    try {
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality, base64: true })
      if (saved.base64 === undefined) throw new Error("the phone gave no picture")
      return saved.base64
    } finally {
      // A camera's picture is tens of megabytes in memory, and a photo is drawn up to three times to fit: each is let go as it is done with.
      image.release()
    }
  } finally {
    context.release()
  }
}

/** A picture the app's camera took, as its proof is sent. Throws a sentence for the screen. */
export const proofOf = (taken: TakenPhoto): Promise<ProofBytes> => photoOf(taken, encode)
