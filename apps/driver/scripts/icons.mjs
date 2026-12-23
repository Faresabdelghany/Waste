// The native Driver App's icons (ADR-0014): a dark truck on the
// theme's accent, drawn as SVG and written as the PNGs app.config.ts names, into assets/. Run it again
// after changing the drawing, and commit the PNGs:
//
//   pnpm --filter @waste/driver icons
//
// The rasteriser is sharp, which the web's Next ships, so no dependency is
// added and nothing leaves the machine. The truck is Phosphor's `Truck`
// (fill weight, MIT).
//
//   icon                — full bleed and opaque: iOS and a legacy Android
//                         launcher cut the corners themselves;
//   adaptive-foreground — the truck alone inside the 66 % a launcher's mask
//                         never cuts, over app.config.ts's background colour;
//   adaptive-monochrome — the same, for a themed icon;
//   splash-icon         — the truck alone, over the splash's accent;
//   notification-icon   — the truck's shape in white, which Android draws
//                         beside the notice that a route is being recorded.
import { mkdir, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, "..", "assets")
const web = createRequire(join(here, "..", "..", "web", "package.json"))
const sharp = createRequire(web.resolve("next"))("sharp")

const ACCENT = "#ff7a2f"
/** The theme's dark, which is what reads on the accent. */
const ON_ACCENT = "#1d1f23"
const TRUCK =
  "M255.43,117l-14-35A15.93,15.93,0,0,0,226.58,72H192V64a8,8,0,0,0-8-8H32A16,16,0,0,0,16,72V184a16,16,0,0,0,16,16H49a32,32,0,0,0,62,0h50a32,32,0,0,0,62,0h17a16,16,0,0,0,16-16V120A8.13,8.13,0,0,0,255.43,117ZM80,208a16,16,0,1,1,16-16A16,16,0,0,1,80,208ZM32,136V72H176v64Zm160,72a16,16,0,1,1,16-16A16,16,0,0,1,192,208Zm0-96V88h34.58l9.6,24Z"
/** The truck's box in its 256 grid: x 16–256, y 56–224. */
const TRUCK_CENTRE = { x: 136, y: 140 }

/** A 512 square with the truck centred at `scale` of its 256 grid, over `background` where one is given. */
function drawing({ scale, background = null, ink = "#ffffff" }) {
  const x = 256 - TRUCK_CENTRE.x * scale
  const y = 256 - TRUCK_CENTRE.y * scale
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  ${background === null ? "" : `<rect width="512" height="512" fill="${background}"/>`}
  <path transform="translate(${x} ${y}) scale(${scale})" fill="${ink}" d="${TRUCK}"/>
</svg>
`
}

const ICONS = [
  { file: "icon.png", svg: drawing({ scale: 1.25, background: ACCENT, ink: ON_ACCENT }), size: 1024, opaque: true },
  // Half the truck's diagonal is 146.5 in its grid; at 0.95 it is 139 of the 169 the mask's safe circle allows.
  { file: "adaptive-foreground.png", svg: drawing({ scale: 0.95, ink: ON_ACCENT }), size: 1024 },
  { file: "adaptive-monochrome.png", svg: drawing({ scale: 0.95 }), size: 1024 },
  { file: "splash-icon.png", svg: drawing({ scale: 1.7, ink: ON_ACCENT }), size: 512 },
  { file: "notification-icon.png", svg: drawing({ scale: 1.9 }), size: 96 },
]

await mkdir(out, { recursive: true })
for (const { file, svg, size, opaque } of ICONS) {
  let image = sharp(Buffer.from(svg), { density: 72 * (size / 512) * 4 }).resize(size, size)
  if (opaque) image = image.flatten({ background: ACCENT })
  await writeFile(join(out, file), await image.png({ compressionLevel: 9 }).toBuffer())
  console.log(`wrote assets/${file} (${size}×${size})`)
}
