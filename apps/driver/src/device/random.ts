// The phone's own randomness (ADR-0014): Hermes has no `crypto` global, so a
// command's id and the installation's are minted through the system's
// generator, expo-crypto, in place of the browser's.
import { getRandomValues, randomUUID } from "expo-crypto"
import { Platform } from "react-native"

/** Fills the bytes from the system's generator: the controller's `fill`. */
export const phoneRandom = (bytes: Uint8Array): Uint8Array => getRandomValues(bytes)

/** This installation's name on its commands, minted once and kept with the Command Queue: `android-<uuid>` or `ios-<uuid>`, where the web's is `web-<uuid>`. */
export const mintDeviceId = (): string => `${Platform.OS}-${randomUUID()}`
