// What the phone makes of a picture before the Command Queue holds it
// (ADR-0014): base64 both ways, a PNG any reader reads, a signature drawn as
// the web's pad draws it, and a photo brought under the bucket's bound.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { crc32, inflateSync } from "node:zlib"

import { PROOF_OBJECT_MAX_BYTES } from "@waste/domain/storage-objects"

import { base64Of, bytesOfBase64, dataUrlOf } from "../base64"
import { photoOf, type EncodePhoto } from "../photo"
import { deflate, grayPng } from "../png"
import { pathOf, sheetOf, sheetScale, signatureOf, signed, SIGNATURE_MAX_EDGE } from "../signature"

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

describe("deflate", () => {
  test("is a zlib stream Node inflates back to the same bytes, whatever they are", () => {
    const cases = [new Uint8Array(0), Uint8Array.from([5]), Uint8Array.from([5, 5]), Uint8Array.from([5, 5, 5]), Uint8Array.from([5, 5, 5, 5]), new Uint8Array(258).fill(9), new Uint8Array(259).fill(9), new Uint8Array(260).fill(9), new Uint8Array(261).fill(9), new Uint8Array(100_000).fill(255), patterned(70_000), Uint8Array.from({ length: 256 }, (_, at) => at), Uint8Array.from({ length: 5_000 }, (_, at) => (at % 700 < 690 ? 255 : at & 0xff))]
    for (const bytes of cases) assert.deepEqual(new Uint8Array(inflateSync(deflate(bytes))), bytes, `length ${bytes.length}`)
  })

  test("takes a sheet of white paper down to almost nothing", () => {
    assert.ok(deflate(new Uint8Array(800 * 400).fill(255)).length < 2_500)
  })
})

/** A PNG's chunks, each one's checksum verified. */
function chunksOf(file: Uint8Array): Array<{ type: string; data: Uint8Array }> {
  assert.deepEqual([...file.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const chunks: Array<{ type: string; data: Uint8Array }> = []
  for (let at = 8; at < file.length; ) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8))
    assert.equal(view.getUint32(at + 8 + length), crc32(file.subarray(at + 4, at + 8 + length)), `${type}'s checksum`)
    chunks.push({ type, data: file.subarray(at + 8, at + 8 + length) })
    at += 12 + length
  }
  return chunks
}

/** A greyscale PNG read back to its pixels. */
function pixelsOf(file: Uint8Array): { width: number; height: number; pixels: Uint8Array } {
  const chunks = chunksOf(file)
  assert.deepEqual(chunks.map((chunk) => chunk.type), ["IHDR", "IDAT", "IEND"])
  const header = chunks[0]!.data
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
  const [width, height] = [view.getUint32(0), view.getUint32(4)]
  assert.deepEqual([...header.subarray(8)], [8, 0, 0, 0, 0], "8-bit greyscale, deflate, no filter method, not interlaced")
  const rows = new Uint8Array(inflateSync(chunks[1]!.data))
  assert.equal(rows.length, (width + 1) * height)
  const pixels = new Uint8Array(width * height)
  for (let row = 0; row < height; row += 1) {
    assert.equal(rows[row * (width + 1)], 0, "each row's filter is none")
    pixels.set(rows.subarray(row * (width + 1) + 1, (row + 1) * (width + 1)), row * width)
  }
  return { width, height, pixels }
}

describe("a greyscale PNG", () => {
  test("reads back to the pixels it was made from", () => {
    const pixels = patterned(37 * 11)
    assert.deepEqual(pixelsOf(grayPng(37, 11, pixels)), { width: 37, height: 11, pixels })
  })

  test("refuses a picture whose bytes do not fit its size", () => {
    assert.throws(() => grayPng(4, 4, new Uint8Array(15)), RangeError)
    assert.throws(() => grayPng(0, 4, new Uint8Array(0)), RangeError)
  })
})

describe("a signature", () => {
  const pad = { width: 320, height: 192 }

  test("is nothing until something is drawn", () => {
    assert.equal(signed([]), false)
    assert.equal(signed([[]]), false)
    assert.equal(signed([[{ x: 10, y: 10 }]]), false)
    assert.equal(signed([[{ x: 10, y: 10 }, { x: 12, y: 11 }]]), true)
  })

  test("is drawn at two pixels a point on a phone, and no wider than the longest edge on a tablet", () => {
    assert.equal(sheetScale(pad), 2)
    assert.equal(sheetScale({ width: 1000, height: 192 }), 1)
    const wide = sheetOf([], { width: 2000, height: 400 })
    assert.deepEqual([wide.width, wide.height], [SIGNATURE_MAX_EDGE, 200])
  })

  test("is ink on white paper where the pen went, the pen's width, and paper elsewhere", () => {
    const { width, height, pixels } = sheetOf([[{ x: 20, y: 50 }, { x: 120, y: 50 }]], pad)
    assert.deepEqual([width, height], [640, 384])
    const at = (x: number, y: number) => pixels[y * width + x]
    // Along the line, at twice the points: full ink at its centre.
    assert.equal(at(140, 99), 0x18)
    assert.equal(at(140, 100), 0x18)
    // The pen is 2.5 points wide, five pixels: ink two pixels off the centre line, paper four off.
    assert.equal(at(140, 98), 0x18)
    assert.equal(at(140, 101), 0x18)
    assert.equal(at(140, 96), 0xff)
    assert.equal(at(140, 104), 0xff)
    // Its edge is softened, neither ink nor paper.
    assert.ok(at(140, 97)! > 0x18 && at(140, 97)! < 0xff)
    // Round ends: nothing well before its start or past its end.
    assert.equal(at(34, 100), 0xff)
    assert.equal(at(246, 100), 0xff)
    assert.equal(at(600, 300), 0xff)
  })

  test("a tap is a dot, and a stroke off the pad's edge draws what is on it without failing", () => {
    const dot = sheetOf([[{ x: 10, y: 10 }]], pad)
    assert.equal(dot.pixels[20 * dot.width + 20], 0x18)
    assert.equal(dot.pixels[20 * dot.width + 30], 0xff)
    const off = sheetOf([[{ x: -50, y: -50 }, { x: 400, y: 300 }]], pad)
    assert.ok(off.pixels.some((shade) => shade === 0x18))
  })

  test("leaves as a PNG of the sheet, small enough to send many times over", () => {
    const strokes = [Array.from({ length: 200 }, (_, at) => ({ x: 20 + at * 1.4, y: 96 + Math.sin(at / 9) * 60 })), [{ x: 40, y: 150 }, { x: 280, y: 160 }]]
    const proof = signatureOf(strokes, pad)
    assert.equal(proof.extension, "png")
    assert.equal(proof.contentType, "image/png")
    assert.deepEqual(pixelsOf(new Uint8Array(proof.bytes)), sheetOf(strokes, pad))
    assert.ok(proof.bytes.byteLength < 60_000, `${proof.bytes.byteLength} bytes`)
    assert.ok(proof.bytes.byteLength < PROOF_OBJECT_MAX_BYTES)
  })

  test("the pad draws each stroke as the path the sheet will hold", () => {
    assert.equal(pathOf([]), "")
    assert.equal(pathOf([{ x: 10.04, y: 20.06 }]), "M10 20.1l0.01 0")
    assert.equal(pathOf([{ x: 1, y: 2 }, { x: 3.333, y: 4 }, { x: 5, y: 6 }]), "M1 2L3.3 4L5 6")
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
