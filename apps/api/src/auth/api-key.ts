// An API Key (M8 of #293, ADR-0012): the bearer token an API Client presents
// in place of a Login's access token.
//
//   wsk_ <company: 22> <key: 22> <secret: 43>
//
// after the prefix, three base64url fields of fixed length and no padding: the
// company's id and the key's id (16 bytes each, a UUID's), then the secret, 32
// random bytes. The company is in the key because a request must name its
// company before anything it reads is fenced (ADR-0001), and the key's own id
// so the row is found by its primary key rather than by its hash. Neither is
// secret: the 256 bits of the secret are the credential, and the database keeps
// only their SHA-256. A secret that random needs no slow hash, since nothing
// guessed from a hash could be tried faster than the 2^256 secrets it was
// drawn from, and the hash is compared in constant time.
//
// A key is told from a JWT by its prefix alone (a JWT begins `eyJ`), so both
// ride the one `Authorization: Bearer` header and every route takes either.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto"

import { API_KEY_PREFIX } from "@waste/domain/access/api-clients"

const UUID_BYTES = 16
const SECRET_BYTES = 32
/** base64url of n bytes, unpadded. */
const encodedLength = (bytes: number) => Math.ceil((bytes * 4) / 3)
const ID_CHARS = encodedLength(UUID_BYTES)
const SECRET_CHARS = encodedLength(SECRET_BYTES)
/** How many characters a key is: the prefix, two ids and the secret. */
export const API_KEY_LENGTH = API_KEY_PREFIX.length + 2 * ID_CHARS + SECRET_CHARS
/** How many characters of the secret the office sees, to tell two keys apart. */
export const HINT_CHARS = 4

const BASE64URL = /^[A-Za-z0-9_-]+$/

export type PresentedKey = { companyId: string; keyId: string; secret: Buffer }

export type MintedKey = {
  /** The whole key, shown once and kept nowhere. */
  token: string
  /** What the row keeps of it. */
  secretSha256: string
  hint: string
}

const hexOfUuid = (uuid: string) => uuid.replaceAll("-", "")

function uuidOfBytes(bytes: Buffer): string {
  const hex = bytes.toString("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** The bytes of a base64url field, or undefined unless the field is the one spelling of exactly that many bytes. */
function decoded(field: string, bytes: number): Buffer | undefined {
  const buffer = Buffer.from(field, "base64url")
  // Node's decoder skips what it cannot read and ignores trailing bits; a field is only ours if it spells its bytes back exactly.
  if (buffer.length !== bytes || buffer.toString("base64url") !== field) return undefined
  return buffer
}

/** The secret's SHA-256, lowercase hex: what `api_key.secret_sha256` holds. */
export const secretSha256 = (secret: Buffer): string => createHash("sha256").update(new Uint8Array(secret)).digest("hex")

/** A new key for a row the caller will write with this id, in this company. */
export function mintApiKey(companyId: string, keyId: string): MintedKey {
  const secret = randomBytes(SECRET_BYTES)
  const encoded = secret.toString("base64url")
  const id = (uuid: string) => Buffer.from(hexOfUuid(uuid), "hex").toString("base64url")
  return { token: `${API_KEY_PREFIX}${id(companyId)}${id(keyId)}${encoded}`, secretSha256: secretSha256(secret), hint: encoded.slice(-HINT_CHARS) }
}

/** Whether a bearer token claims to be an API Key; whether it is one is `presentedKey`'s question. */
export const isApiKey = (token: string): boolean => token.startsWith(API_KEY_PREFIX)

/** The three parts of a key as presented, or null for anything that is not exactly a key's shape. */
export function presentedKey(token: string): PresentedKey | null {
  if (!isApiKey(token) || token.length !== API_KEY_LENGTH) return null
  const body = token.slice(API_KEY_PREFIX.length)
  if (!BASE64URL.test(body)) return null
  const company = decoded(body.slice(0, ID_CHARS), UUID_BYTES)
  const key = decoded(body.slice(ID_CHARS, 2 * ID_CHARS), UUID_BYTES)
  const secret = decoded(body.slice(2 * ID_CHARS), SECRET_BYTES)
  if (company === undefined || key === undefined || secret === undefined) return null
  return { companyId: uuidOfBytes(company), keyId: uuidOfBytes(key), secret }
}

/** Whether the secret presented is the one whose hash the row keeps, compared in constant time. */
export function secretMatches(secret: Buffer, stored: string): boolean {
  const presented = Buffer.from(secretSha256(secret), "hex")
  const kept = Buffer.from(stored, "hex")
  return kept.length === presented.length && timingSafeEqual(new Uint8Array(presented), new Uint8Array(kept))
}
