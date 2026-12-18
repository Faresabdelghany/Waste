// The emulator flows, in order, against the local stack (README.md beside
// this file): a route readied by prepare.ts, the emulator's way to the API
// and Auth opened with `adb reverse`, closed for the flow that runs with no
// signal and opened again, and at the end the day read back as the office
// reads it. The app is already built and installed on the running emulator.
//
//   pnpm --filter @waste/driver test:emulator
import { execFileSync, spawnSync } from "node:child_process"
import { join } from "node:path"

const API = (process.env.E2E_API_URL ?? "http://127.0.0.1:3001").replace(/\/+$/, "")
const AUTH = (process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:54321").replace(/\/+$/, "")
const ANON_KEY = process.env.E2E_SUPABASE_ANON_KEY ?? ""
const ADMIN = process.env.E2E_LOGIN_EMAIL ?? "fares.abdelghany@kystbyen.example"
const DRIVER = process.env.E2E_DRIVER_EMAIL ?? "mads.jensen@kystbyen.example"
const PASSWORD = process.env.E2E_LOGIN_PASSWORD ?? "local-waste-password"
const APP_ID = process.env.DRIVER_APP_ID ?? "app.waste.driver"
const MAESTRO = process.env.MAESTRO_BIN ?? "maestro"
const ADB = process.env.ANDROID_HOME === undefined ? "adb" : join(process.env.ANDROID_HOME, "platform-tools", "adb")
const HERE = import.meta.dirname

/** The ports the app was built to reach on its own loopback, which `adb reverse` carries to this machine. */
const PORTS = [API, AUTH].map((origin) => {
  const url = new URL(origin)
  if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error(`${origin} is not this machine: the flows run against a local stack alone`)
  return url.port
})

const adb = (...args: string[]): string => execFileSync(ADB, args, { encoding: "utf8" })
const signal = (on: boolean) => {
  for (const port of PORTS) {
    if (on) adb("reverse", `tcp:${port}`, `tcp:${port}`)
    else spawnSync(ADB, ["reverse", "--remove", `tcp:${port}`])
  }
}

function flow(file: string, values: Readonly<Record<string, string>>): void {
  console.log(`\n── ${file} ──`)
  const env = Object.entries(values).flatMap(([name, value]) => ["-e", `${name}=${value}`])
  const run = spawnSync(MAESTRO, ["test", ...env, join(HERE, "flows", file)], { stdio: "inherit", env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: "1" } })
  if (run.status !== 0) throw new Error(`${file} failed`)
}

async function officeReads(routeId: string): Promise<void> {
  const signedIn = await fetch(`${AUTH}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, "content-type": "application/json" }, body: JSON.stringify({ email: ADMIN, password: PASSWORD }) })
  if (!signedIn.ok) throw new Error(`signing in as ${ADMIN}: ${signedIn.status}`)
  const headers = { authorization: `Bearer ${((await signedIn.json()) as { access_token: string }).access_token}` }
  const read = async <Answer>(path: string): Promise<Answer> => {
    const response = await fetch(`${API}${path}`, { headers })
    if (!response.ok) throw new Error(`GET ${path}: ${response.status} ${await response.text()}`)
    return (await response.json()) as Answer
  }
  const route = await read<{ status: string; pickups: Array<{ position: number; status: string; reason: string | null; arrivedAt: string | null }> }>(`/routes/${routeId}`)
  const track = await read<{ points: unknown[] }>(`/routes/${routeId}/positions`)
  const inOrder = [...route.pickups].sort((a, b) => a.position - b.position)
  const stops = inOrder.map((stop) => (stop.reason === null ? stop.status : `${stop.status} (${stop.reason})`))
  console.log(`\nThe office reads: route ${route.status}; stops ${stops.join(", ")}; ${track.points.length} position(s) on the track`)
  // Stop 3 was arrived at and never served, so the end skipped it; stop 4 was completed with no signal.
  const expected = ["completed", "skipped (not-presented)", "skipped (route-ended)", "completed"]
  if (route.status !== "completed") throw new Error(`the route is ${route.status}, not completed`)
  if (stops.slice(0, 4).join() !== expected.join()) throw new Error(`the first four stops read ${stops.slice(0, 4).join(", ")}, not ${expected.join(", ")}`)
  if (inOrder[2]?.arrivedAt == null) throw new Error("the arrival tapped with no signal never reached the server")
  if (stops.some((stop) => stop === "planned")) throw new Error("the end left a stop planned")
  if (track.points.length === 0) throw new Error("the phone recorded no position for the route")
}

async function main(): Promise<void> {
  if (ANON_KEY === "") throw new Error("E2E_SUPABASE_ANON_KEY is not set: the local stack's publishable key, from `supabase status -o env`")
  if (!adb("devices").split("\n").some((line) => /\tdevice$/.test(line))) throw new Error("no emulator is running: start one, and install the app on it")
  const prepared = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", join(HERE, "prepare.ts")], { encoding: "utf8" }).trim().split("\n").at(-1) ?? "{}") as { routeId: string; label: string; stops: number }
  console.log(`Route ${prepared.label} is dispatched to the driver, ${prepared.stops} stops`)
  const values = { APP_ID, DRIVER_EMAIL: DRIVER, DRIVER_PASSWORD: PASSWORD, ROUTE_LABEL: prepared.label }

  // Somewhere to be: the phone's position rides on a start and on every stop's outcome.
  spawnSync(ADB, ["emu", "geo", "fix", "12.5683", "55.6761"])
  signal(true)
  try {
    flow("01-sign-in-and-drive.yaml", values)
    // The route runs: the location service is in the foreground, with its notice, whatever screen is shown.
    const services = adb("shell", "dumpsys", "activity", "services", APP_ID)
    if (!/isForeground=true/.test(services)) throw new Error("the route is running and no foreground service is: positions would stop with the screen")
    signal(false)
    flow("02-no-signal.yaml", values)
    signal(true)
    flow("03-finish.yaml", values)
    await officeReads(prepared.routeId)
    console.log("\nThe emulator flows passed.")
  } finally {
    signal(false)
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
