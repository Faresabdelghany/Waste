// The Driver App's home-screen icons (#145, made installable for #106's
// stand-in): a white truck on the theme's primary blue, drawn here as SVG and
// written as the PNGs the web manifest (lib/driver/web-manifest.ts) and the
// driver layout's apple-touch-icon name, into public/driver-icons/. Run it
// again after changing the drawing, and commit the PNGs:
//
//   node apps/web/scripts/driver-icons.mjs
//
// The rasteriser is sharp, which Next ships for its image optimiser, so no
// dependency is added and nothing leaves the machine. The truck is Phosphor's
// `Truck` (fill weight, MIT), the glyph the Driver App's header draws.
//
//   any       — a rounded square, the truck at about 60 % of its width;
//   maskable  — full bleed, the truck inside the 80 % circle a launcher may
//               cut it to (https://web.dev/articles/maskable-icon);
//   apple     — full bleed and opaque: iOS rounds the corners itself.
import { mkdir, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, "..", "public", "driver-icons")
const sharp = createRequire(createRequire(import.meta.url).resolve("next"))("sharp")

/** globals.css's `--primary`, oklch(0.43 0.215 254.5), in sRGB. */
const PRIMARY = "#0044c0"
const TRUCK =
  "M255.43,117l-14-35A15.93,15.93,0,0,0,226.58,72H192V64a8,8,0,0,0-8-8H32A16,16,0,0,0,16,72V184a16,16,0,0,0,16,16H49a32,32,0,0,0,62,0h50a32,32,0,0,0,62,0h17a16,16,0,0,0,16-16V120A8.13,8.13,0,0,0,255.43,117ZM80,208a16,16,0,1,1,16-16A16,16,0,0,1,80,208ZM32,136V72H176v64Zm160,72a16,16,0,1,1,16-16A16,16,0,0,1,192,208Zm0-96V88h34.58l9.6,24Z"
/** The truck's box in its 256 grid: x 16–256, y 56–224. */
const TRUCK_CENTRE = { x: 136, y: 140 }

/** A 512 square with the truck centred at `scale` of its 256 grid. */
function drawing({ corner, scale }) {
  const x = 256 - TRUCK_CENTRE.x * scale
  const y = 256 - TRUCK_CENTRE.y * scale
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${corner}" fill="${PRIMARY}"/>
  <path transform="translate(${x} ${y}) scale(${scale})" fill="#ffffff" d="${TRUCK}"/>
</svg>
`
}

const ANY = drawing({ corner: 112, scale: 1.25 })
const FULL_BLEED = drawing({ corner: 0, scale: 1.25 })
// Half the truck's diagonal is 146.5 in its grid; at 1.1 it is 161 of the 205 the safe circle allows.
const MASKABLE = drawing({ corner: 0, scale: 1.1 })

const ICONS = [
  { file: "icon-192.png", svg: ANY, size: 192 },
  { file: "icon-512.png", svg: ANY, size: 512 },
  { file: "icon-maskable-512.png", svg: MASKABLE, size: 512 },
  { file: "apple-touch-icon.png", svg: FULL_BLEED, size: 180, opaque: true },
]

await mkdir(out, { recursive: true })
for (const { file, svg, size, opaque } of ICONS) {
  let image = sharp(Buffer.from(svg), { density: 72 * (size / 512) * 4 }).resize(size, size)
  if (opaque) image = image.flatten({ background: PRIMARY })
  await writeFile(join(out, file), await image.png({ compressionLevel: 9 }).toBuffer())
  console.log(`wrote public/driver-icons/${file} (${size}×${size})`)
}
await writeFile(join(out, "icon.svg"), ANY)
console.log("wrote public/driver-icons/icon.svg")
