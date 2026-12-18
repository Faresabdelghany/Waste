// The phone's camera and image tools behind photo.ts (ADR-0014): the system's
// own camera screen takes the picture (expo-image-picker), and the system's
// image code draws it again to fit and encodes it (expo-image-manipulator).
// The picture is never saved to the photo library and never read from it.
import { ImageManipulator, SaveFormat } from "expo-image-manipulator"
import { getCameraPermissionsAsync, launchCameraAsync, requestCameraPermissionsAsync } from "expo-image-picker"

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

/** The web's sentence for a photo it could not read (proof-images.ts). */
export const CAMERA_FAILED = "This photo could not be read; take another"
export const CAMERA_REFUSED = "The camera is not allowed for this app. Allow it in the phone's settings to take a photo."

/** Opens the camera and answers the photo as it will be sent; null where the driver took none. Throws a sentence for the screen. */
export async function takePhoto(): Promise<ProofBytes | null> {
  const held = await getCameraPermissionsAsync()
  const permission = held.granted || !held.canAskAgain ? held : await requestCameraPermissionsAsync()
  if (!permission.granted) throw new Error(CAMERA_REFUSED)
  // The camera's own quality is left high: the photo is encoded once, to fit, by photo.ts.
  const result = await launchCameraAsync({ mediaTypes: ["images"], quality: 1, exif: false, allowsEditing: false }).catch(() => {
    // The camera's own failure is a module's message, not a sentence for a driver.
    throw new Error(CAMERA_FAILED)
  })
  const asset = result.canceled ? undefined : result.assets[0]
  if (asset === undefined) return null
  const taken: TakenPhoto = { uri: asset.uri, width: asset.width, height: asset.height }
  return photoOf(taken, encode)
}
