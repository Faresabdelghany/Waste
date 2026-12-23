// Bytes to and from base64 in plain JavaScript: the phone's image tools hand
// a picture over as base64 (photo.ts), and a screen shows a proof's bytes as
// a `data:` URL. Hermes's `atob` and `btoa` take a binary string a megabyte
// long badly, so nothing here goes through one.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

const VALUE_OF = new Int16Array(128).fill(-1)
for (let index = 0; index < ALPHABET.length; index += 1) VALUE_OF[ALPHABET.charCodeAt(index)] = index

export function base64Of(bytes: Uint8Array): string {
  let text = ""
  // In pieces: a string built a character at a time over megabytes is slow on Hermes.
  for (let start = 0; start < bytes.length; start += 3 * 4096) {
    const end = Math.min(bytes.length, start + 3 * 4096)
    let piece = ""
    for (let at = start; at < end; at += 3) {
      const [a, b, c] = [bytes[at] ?? 0, bytes[at + 1] ?? 0, bytes[at + 2] ?? 0]
      piece += ALPHABET[a >> 2]! + ALPHABET[((a & 3) << 4) | (b >> 4)]!
      piece += at + 1 < bytes.length ? ALPHABET[((b & 15) << 2) | (c >> 6)]! : "="
      piece += at + 2 < bytes.length ? ALPHABET[c & 63]! : "="
    }
    text += piece
  }
  return text
}

/** The bytes a base64 text spells, or null where it is not base64: padding and line breaks are taken as they come. */
export function bytesOfBase64(text: string): Uint8Array | null {
  let length = 0
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at)
    if (code === 61 || code === 10 || code === 13) continue
    if (code >= 128 || VALUE_OF[code] === -1) return null
    length += 1
  }
  if (length % 4 === 1) return null
  const bytes = new Uint8Array(Math.floor((length * 3) / 4))
  let [held, bits, out] = [0, 0, 0]
  for (let at = 0; at < text.length; at += 1) {
    const value = VALUE_OF[text.charCodeAt(at)] ?? -1
    if (value < 0) continue
    held = (held << 6) | value
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes[out++] = (held >> bits) & 0xff
    }
  }
  return bytes
}

/** A proof's bytes as a `data:` URL, for the screen to show what goes. */
export const dataUrlOf = ({ contentType, bytes }: { contentType: string; bytes: ArrayBuffer }): string => `data:${contentType};base64,${base64Of(new Uint8Array(bytes))}`
