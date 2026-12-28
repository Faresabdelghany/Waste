// An allowance: so many requests a minute from one client, counted in this
// process's memory. The API Keys' (auth/principal.ts) counts each key by its
// id, and the weighbridge's (routes/weighbridge.ts) each company. The API runs
// as one instance on the Pilot (ADR-0008), and a restart forgets a minute's
// counts, which is the most it could cost.
const WINDOW_MS = 60_000
/** How many clients a window remembers before the oldest windows are forgotten early. */
const REMEMBERED_CLIENTS = 10_000

type Taken = { allowed: true } | { allowed: false; retryAfterSeconds: number }

const secondsLeft = (start: number, at: number): number => Math.max(1, Math.ceil((start + WINDOW_MS - at) / 1000))

function forget(windows: Map<string, { start: number }>, at: number): void {
  for (const [key, window] of windows) if (at - window.start >= WINDOW_MS) windows.delete(key)
  if (windows.size < REMEMBERED_CLIENTS) return
  const oldest = [...windows.entries()].sort((a, b) => a[1].start - b[1].start).slice(0, REMEMBERED_CLIENTS / 2)
  for (const [key] of oldest) windows.delete(key)
}

/** A fixed window per client: `take` counts a request and says whether it fits, and when the client may ask again if not. */
export class Allowance {
  readonly #windows = new Map<string, { start: number; count: number }>()

  constructor(
    readonly perMinute: number,
    readonly now: () => Date,
  ) {}

  take(client: string): Taken {
    const at = this.now().getTime()
    const window = this.#windows.get(client)
    if (window === undefined || at - window.start >= WINDOW_MS) {
      if (this.#windows.size >= REMEMBERED_CLIENTS) forget(this.#windows, at)
      this.#windows.set(client, { start: at, count: 1 })
      return { allowed: true }
    }
    if (window.count < this.perMinute) {
      window.count += 1
      return { allowed: true }
    }
    return { allowed: false, retryAfterSeconds: secondsLeft(window.start, at) }
  }
}
