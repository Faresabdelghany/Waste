// A greyscale picture as PNG, in plain JavaScript: the signature a customer
// drew is rasterised on the phone (signature.ts) and has to leave as the same
// `image/png` the web's canvas makes, with no native view to capture and no
// compression library to carry. The stream inside is deflate's simplest that
// still shrinks a sheet of mostly white paper: fixed Huffman codes and runs
// of one repeated byte (a match at distance one), which takes a signature of
// a few hundred thousand pixels down to a few kilobytes. Any PNG reader
// reads it; the test inflates it with Node's own zlib.

const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n += 1) {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[n] = c >>> 0
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let at = 0; at < bytes.length; at += 1) crc = CRC_TABLE[(crc ^ bytes[at]!) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function adler32(bytes: Uint8Array): number {
  let [a, b] = [1, 0]
  for (let at = 0; at < bytes.length; ) {
    // 5552 bytes is the most the two sums take before they must be reduced.
    const end = Math.min(bytes.length, at + 5552)
    for (; at < end; at += 1) {
      a += bytes[at]!
      b += a
    }
    a %= 65521
    b %= 65521
  }
  return ((b << 16) | a) >>> 0
}

/** Deflate's length codes: the least length each of 257..285 stands for, and its extra bits. */
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]

function bitWriter(capacity: number) {
  let bytes = new Uint8Array(capacity)
  let [length, held, bits] = [0, 0, 0]
  const push = (byte: number) => {
    if (length === bytes.length) {
      const grown = new Uint8Array(bytes.length * 2)
      grown.set(bytes)
      bytes = grown
    }
    bytes[length++] = byte
  }
  /** Bits as deflate packs everything but a Huffman code: the least significant first. */
  const write = (value: number, count: number) => {
    held |= value << bits
    bits += count
    while (bits >= 8) {
      push(held & 0xff)
      held >>>= 8
      bits -= 8
    }
  }
  return {
    write,
    /** A Huffman code, which goes most significant bit first. */
    code: (code: number, count: number) => {
      let reversed = 0
      for (let bit = 0; bit < count; bit += 1) reversed |= ((code >> bit) & 1) << (count - 1 - bit)
      write(reversed, count)
    },
    done: (): Uint8Array => {
      if (bits > 0) push(held & 0xff)
      return bytes.subarray(0, length)
    },
  }
}

/** A zlib stream of the bytes: one block of fixed Huffman codes, a run of one byte written as a match at distance one. */
export function deflate(bytes: Uint8Array): Uint8Array {
  const out = bitWriter(Math.max(64, bytes.length >> 3))
  out.write(0x78, 8)
  out.write(0x01, 8)
  out.write(1, 1) // the last block
  out.write(1, 2) // of fixed Huffman codes
  const literal = (value: number) => {
    if (value < 144) out.code(0x30 + value, 8)
    else if (value < 256) out.code(0x190 + value - 144, 9)
    else if (value < 280) out.code(value - 256, 7)
    else out.code(0xc0 + value - 280, 8)
  }
  for (let at = 0; at < bytes.length; ) {
    const byte = bytes[at]!
    literal(byte)
    at += 1
    let run = 0
    while (at + run < bytes.length && bytes[at + run] === byte) run += 1
    // A match is three bytes at least, and 258 at most; what a run leaves under three goes as literals on the next turn.
    while (run >= 3) {
      const length = Math.min(run, 258)
      let symbol = LENGTH_BASE.length - 1
      while (LENGTH_BASE[symbol]! > length) symbol -= 1
      literal(257 + symbol)
      out.write(length - LENGTH_BASE[symbol]!, LENGTH_EXTRA[symbol]!)
      out.code(0, 5) // distance one
      at += length
      run -= length
    }
  }
  literal(256)
  const stream = out.done()
  const whole = new Uint8Array(stream.length + 4)
  whole.set(stream)
  new DataView(whole.buffer).setUint32(stream.length, adler32(bytes))
  return whole
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const whole = new Uint8Array(12 + data.length)
  const view = new DataView(whole.buffer)
  view.setUint32(0, data.length)
  for (let at = 0; at < 4; at += 1) whole[4 + at] = type.charCodeAt(at)
  whole.set(data, 8)
  view.setUint32(8 + data.length, crc32(whole.subarray(4, 8 + data.length)))
  return whole
}

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** An 8-bit greyscale picture, row by row from the top, as a PNG file's bytes. */
export function grayPng(width: number, height: number, pixels: Uint8Array): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new RangeError("A picture is at least one pixel each way")
  if (pixels.length !== width * height) throw new RangeError("A picture has one byte for each pixel")
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8 // bits a sample
  header[9] = 0 // greyscale
  // Each row behind the byte that names its filter: none.
  const rows = new Uint8Array((width + 1) * height)
  for (let row = 0; row < height; row += 1) rows.set(pixels.subarray(row * width, (row + 1) * width), row * (width + 1) + 1)
  const parts = [SIGNATURE, chunk("IHDR", header), chunk("IDAT", deflate(rows)), chunk("IEND", new Uint8Array(0))]
  const file = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    file.set(part, at)
    at += part.length
  }
  return file
}
