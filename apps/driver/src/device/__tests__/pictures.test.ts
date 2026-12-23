// What the phone makes of a picture before the Command Queue holds it
// (ADR-0014): base64 both ways, and a photo brought under the bucket's bound.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { PROOF_OBJECT_MAX_BYTES } from "@waste/domain/storage-objects"

import { base64Of, bytesOfBase64, dataUrlOf } from "../base64"
import { photoOf, type EncodePhoto } from "../photo"

/** Bytes a test can tell apart, none of them random. */
const patterned = (length: number, seed = 7): Uint8Array => Uint8Array.from({ length }, (_, at) => (at * 31 + seed * 17 + (at >> 3)) & 0xff)

describe("base64", () => {
  test("spells every length as Node's own does, and reads it back", () => {
    for (const length of [0, 1, 2, 3, 4, 5, 255, 256, 12_287, 12_288, 12_289, 40_000]) {
      const bytes = patterned(length)
      const text = base64Of(bytes)
      assert.equal(text, Buffer.from(bytes).toString("base64"), `length ${length}`)
      assert.deepEqual(bytesOfBase64(text), bytes, `length ${length}`)
    }
  })

  test("reads what a phone's tools hand over: line breaks and missing padding", () => {
    assert.deepEqual(bytesOfBase64("aGVs\nbG8=\r\n"), Uint8Array.from(Buffer.from("hello")))
    assert.deepEqual(bytesOfBase64("aGVsbG8"), Uint8Array.from(Buffer.from("hello")))
  })

  test("answers null for what is not base64", () => {
    assert.equal(bytesOfBase64("not base64!"), null)
    assert.equal(bytesOfBase64("file:///photo.jpg"), null)
    assert.equal(bytesOfBase64("a"), null)
    assert.equal(bytesOfBase64("héllo"), null)
  })

  test("a proof's bytes as a data URL the screen can show", () => {
    assert.equal(dataUrlOf({ contentType: "image/png", bytes: Uint8Array.from([1, 2, 3]).buffer }), "data:image/png;base64,AQID")
  })
})

describe("a photo", () => {
  const taken = { uri: "file:///cache/photo.jpg", width: 4000, height: 3000 }
  const jpeg = (length: number) => Buffer.alloc(length, 0xd8).toString("base64")

  test("is drawn to fit the longest edge and sent as JPEG at the best quality that fits", async () => {
    const asked: Array<[number, number, number]> = []
    const encode: EncodePhoto = async (_photo, size, quality) => {
      asked.push([size.width, size.height, quality])
      return jpeg(300_000)
    }
    const proof = await photoOf(taken, encode)
    assert.deepEqual(asked, [[1600, 1200, 0.8]])
    assert.deepEqual([proof.extension, proof.contentType, proof.bytes.byteLength], ["jpg", "image/jpeg", 300_000])
  })

  test("a small picture is not enlarged", async () => {
    const asked: Array<[number, number]> = []
    await photoOf({ uri: "file:///small.jpg", width: 640, height: 480 }, async (_photo, size) => (asked.push([size.width, size.height]), jpeg(10)))
    assert.deepEqual(asked, [[640, 480]])
  })

  test("tries each lower quality while the picture is over the bucket's bound, and says so when none fits", async () => {
    const qualities: number[] = []
    const shrinking: EncodePhoto = async (_photo, _size, quality) => {
      qualities.push(quality)
      return jpeg(quality > 0.5 ? PROOF_OBJECT_MAX_BYTES + 1 : PROOF_OBJECT_MAX_BYTES)
    }
    assert.equal((await photoOf(taken, shrinking)).bytes.byteLength, PROOF_OBJECT_MAX_BYTES)
    assert.deepEqual(qualities, [0.8, 0.6, 0.4])
    await assert.rejects(photoOf(taken, async () => jpeg(PROOF_OBJECT_MAX_BYTES + 1)), { message: "This photo is too large to send; take another" })
  })

  test("says a picture the phone cannot read could not be read", async () => {
    const unread = { message: "This photo could not be read; take another" }
    await assert.rejects(photoOf(taken, async () => Promise.reject(new Error("decode failed"))), unread)
    await assert.rejects(photoOf(taken, async () => ""), unread)
    await assert.rejects(photoOf(taken, async () => "file:///not-base64.jpg"), unread)
    await assert.rejects(photoOf({ ...taken, width: 0 }, async () => jpeg(10)), unread)
  })
})
