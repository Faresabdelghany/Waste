// The emulator flows, in order, against the local stack (README.md beside
// this file): a route readied by prepare.ts, the emulator's way to the API
// and Auth opened with `adb reverse`, closed for the flow that runs with no
// signal and opened again, and the day read back as the office reads it;
// then the account, and a second route for every proof, exception and
// route action the first leaves out, read back the same way. The app is
// already built and installed on the running emulator.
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
/** What the account flow changes the driver's password to, and back from. */
const OTHER_PASSWORD = `${PASSWORD}-changed`
const OFFICE_MESSAGE = "Customer at stop 5 asks you to ring the bell"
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

type Session = { access_token: string }

async function signIn(email: string, password: string): Promise<string | null> {
  const ask = () => fetch(`${AUTH}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, "content-type": "application/json" }, body: JSON.stringify({ email, password }) })
  // Asked again once: a flow runs for minutes, and the connection kept from before it may have been closed at the other end.
  const answer = await ask().catch(ask)
  return answer.ok ? ((await answer.json()) as Session).access_token : null
}

/** The API as one login calls it. */
async function door(email: string): Promise<{ read: <Answer>(path: string) => Promise<Answer>; write: (path: string, body: unknown) => Promise<void> }> {
  const token = await signIn(email, PASSWORD)
  if (token === null) throw new Error(`signing in as ${email} was refused`)
  const headers = { authorization: `Bearer ${token}` }
  return {
    read: async <Answer>(path: string): Promise<Answer> => {
      const response = await fetch(`${API}${path}`, { headers })
      if (!response.ok) throw new Error(`GET ${path}: ${response.status} ${await response.text()}`)
      return (await response.json()) as Answer
    },
    write: async (path, body) => {
      const response = await fetch(`${API}${path}`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) })
      if (!response.ok) throw new Error(`POST ${path}: ${response.status} ${await response.text()}`)
    },
  }
}

/** The driver's password as the flows expect it: an account flow that stopped half way leaves the other one, and every later run would be refused at sign-in. */
async function driverPasswordRestored(): Promise<void> {
  if ((await signIn(DRIVER, PASSWORD)) !== null) return
  const token = await signIn(DRIVER, OTHER_PASSWORD)
  if (token === null) throw new Error(`${DRIVER} signs in with neither the flows' password nor the one the account flow sets`)
  const answer = await fetch(`${AUTH}/auth/v1/user`, { method: "PUT", headers: { apikey: ANON_KEY, authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) })
  if (!answer.ok) throw new Error(`putting ${DRIVER}'s password back: ${answer.status} ${await answer.text()}`)
  console.log(`${DRIVER}'s password was the account flow's; it is the flows' again`)
}

type Stop = { id: string; position: number; status: string; reason: string | null; arrivedAt: string | null; fill: string | null; containerLabel: string | null }
type OfficeRoute = { status: string; actual: { trailerId: string | null }; pickups: Stop[] }
type Proof = { kind: string; weightKg: number | null; note: string | null; reason: string | null }

const inOrder = (route: OfficeRoute): Stop[] => [...route.pickups].sort((a, b) => a.position - b.position)
const told = (stop: Stop): string => (stop.reason === null ? stop.status : `${stop.status} (${stop.reason})`)
const must = (holds: boolean, otherwise: string): void => {
  if (!holds) throw new Error(otherwise)
}

async function officeReads(routeId: string): Promise<void> {
  const office = await door(ADMIN)
  const route = await office.read<OfficeRoute>(`/routes/${routeId}`)
  const track = await office.read<{ points: unknown[] }>(`/routes/${routeId}/positions`)
  const stops = inOrder(route).map(told)
  console.log(`\nThe office reads: route ${route.status}; stops ${stops.join(", ")}; ${track.points.length} position(s) on the track`)
  // Stop 3 was arrived at and never served, so the end skipped it; stop 4 was completed with no signal.
  const expected = ["completed", "skipped (not-presented)", "skipped (route-ended)", "completed"]
  must(route.status === "completed", `the route is ${route.status}, not completed`)
  must(stops.slice(0, 4).join() === expected.join(), `the first four stops read ${stops.slice(0, 4).join(", ")}, not ${expected.join(", ")}`)
  must(inOrder(route)[2]?.arrivedAt != null, "the arrival tapped with no signal never reached the server")
  must(!stops.includes("planned"), "the end left a stop planned")
  must(track.points.length > 0, "the phone recorded no position for the route")
}

/** The second route as the office reads it: what flows 05 and 06 tapped, each where the office looks for it. */
async function officeReadsTheSecond(routeId: string): Promise<void> {
  const office = await door(ADMIN)
  const route = await office.read<OfficeRoute>(`/routes/${routeId}`)
  const stops = inOrder(route)
  const [first, second, third] = stops
  if (first === undefined || second === undefined || third === undefined) throw new Error("the second route has fewer than three stops")
  console.log(`\nThe office reads of the second: route ${route.status}; stops ${stops.map(told).join(", ")}`)
  must(route.status === "completed", `the second route is ${route.status}, not completed`)
  must(route.actual.trailerId !== null, "the trailer picked at the start is not on the route")
  must(stops.slice(0, 3).map(told).join() === "completed,failed (safety),skipped (route-ended)", `the first three stops read ${stops.slice(0, 3).map(told).join(", ")}`)
  must(third.arrivedAt === null, "a problem report arrived at the stop it was about")
  must(first.fill === "three-quarters", `stop 1's fill reads ${first.fill}`)

  const { proofs } = await office.read<{ proofs: Proof[] }>(`/pickups/${first.id}`)
  const kinds = proofs.map((proof) => proof.kind)
  // The scan is the arrival: the two codes the door refused left nothing behind.
  must(kinds.filter((kind) => kind === "arrival").length === 1, `stop 1 holds ${kinds.filter((kind) => kind === "arrival").length} arrivals for one accepted scan`)
  for (const kind of ["signature", "completion"]) must(kinds.includes(kind), `stop 1 holds no ${kind}: ${kinds.join(", ")}`)
  const { items: objects } = await office.read<{ items: Array<{ url: string | null }> }>(`/pickups/${first.id}/proof-objects`)
  must(objects.length === 1 && objects[0]?.url != null, `stop 1 holds ${objects.length} stored object(s), not its one signature`)
  const drawn = await fetch(objects[0]?.url ?? "")
  must(drawn.ok && drawn.headers.get("content-type") === "image/png" && (await drawn.arrayBuffer()).byteLength > 500, "the stored signature is not a drawn PNG")

  const tickets = (await office.read<{ items: Array<{ description: string; links: { pickupId: string | null } }> }>(`/tickets?routeId=${routeId}&limit=50`)).items
  const ticketed = (pickupId: string | null, words: string): boolean => tickets.some((ticket) => (ticket.links.pickupId ?? null) === pickupId && ticket.description.includes(words))
  must(ticketed(second.id, "Safety"), "the failed stop opened no ticket")
  must(ticketed(third.id, "Gate locked, no key in the box"), "the problem at stop 3 opened no ticket on it")
  must(ticketed(null, "Hydraulic oil leaking from the lift"), "the problem on the route opened no ticket")

  const unloads = (await office.read<{ items: Array<{ grossKg: number | null; tareKg: number | null; netKg: number; weighbridgeTicket: string | null; refusal: { reason: string; note: string | null } | null }> }>(`/unloads?routeId=${routeId}&limit=50`)).items
  must(unloads.some((unload) => unload.grossKg === 14200 && unload.tareKg === 12360 && unload.netKg === 1840 && unload.weighbridgeTicket === "WB-7781" && unload.refusal == null), "the weighed unload is not as the bridge read it")
  must(unloads.some((unload) => unload.netKg === 900 && unload.refusal?.reason === "fraction-not-accepted" && unload.refusal.note === "Too much plastic film"), "the refused load is not as the station put it")

  const thread = await office.read<Array<{ author: string; body: string }>>(`/routes/${routeId}/messages`)
  must(thread.map((message) => `${message.author}: ${message.body}`).join(" | ") === `office: ${OFFICE_MESSAGE} | driver: Will do. Running 20 minutes late.`, "the thread is not the office's message and the driver's answer")
}

type Prepared = { routeId: string; label: string; stops: number }
const prepare = (): Prepared => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", join(HERE, "prepare.ts")], { encoding: "utf8" }).trim().split("\n").at(-1) ?? "{}") as Prepared

async function main(): Promise<void> {
  if (ANON_KEY === "") throw new Error("E2E_SUPABASE_ANON_KEY is not set: the local stack's publishable key, from `supabase status -o env`")
  if (!adb("devices").split("\n").some((line) => /\tdevice$/.test(line))) throw new Error("no emulator is running: start one, and install the app on it")
  await driverPasswordRestored()
  const prepared = prepare()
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

    flow("04-account.yaml", { ...values, OFFICE_EMAIL: ADMIN, OTHER_PASSWORD })

    const second = prepare()
    console.log(`\nRoute ${second.label} is dispatched to the driver, ${second.stops} stops`)
    const office = await door(ADMIN)
    const labels = inOrder(await office.read<OfficeRoute>(`/routes/${second.routeId}`)).map((stop) => stop.containerLabel)
    const [first, next, third] = labels
    if (first == null || next == null || third == null) throw new Error("the second route's first three stops are not each a container's")
    const trailer = (await (await door(DRIVER)).read<{ vehicles: Array<{ kind: string; label: string }> }>("/driver/me")).vehicles.find((vehicle) => vehicle.kind === "trailer")
    if (trailer === undefined) throw new Error("the driver's project has no trailer to start a route with")
    await office.write(`/routes/${second.routeId}/messages`, { body: OFFICE_MESSAGE })
    const more = { ...values, ROUTE_LABEL: second.label, STOP_1: first, STOP_2: next, STOP_3: third, TRAILER: trailer.label, OFFICE_MESSAGE }
    flow("05-proof-and-exceptions.yaml", more)
    flow("06-route-and-office.yaml", more)
    await officeReadsTheSecond(second.routeId)
    if (/isForeground=true/.test(adb("shell", "dumpsys", "activity", "services", APP_ID))) throw new Error("no route is running and the location service still is")
    console.log("\nThe emulator flows passed.")
  } finally {
    signal(false)
    await driverPasswordRestored().catch((error: unknown) => console.error(error instanceof Error ? error.message : error))
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
